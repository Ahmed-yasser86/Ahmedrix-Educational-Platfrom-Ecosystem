const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { mapNodeApiToRtmp, buildSignedRtmpUrl, pickStreamSource, parseOverrideMap, parseNodeMap, isActivePublisherStream, isFreshPublisherStream, parseHlsVariants } = require('./lib');

const PORT = Number(process.env.PORT || 8090);
const POLL_INTERVAL_MS = Math.max(1000, Number(process.env.POLL_INTERVAL_MS || 5000));
const CLEANUP_TTL_MS = Math.max(0, Number(process.env.CLEANUP_TTL_MS || 60000));
const STREAM_STALE_MS = Math.max(10_000, Number(process.env.STREAM_STALE_MS || 45_000));
const STREAM_STARTUP_GRACE_MS = Math.max(0, Number(process.env.STREAM_STARTUP_GRACE_MS || 20_000));
const HLS_ROOT = path.resolve(process.env.HLS_ROOT || '/hls');
const RTMP_HOST = process.env.RTMP_HOST || 'video-lb';
const RTMP_PORT = process.env.RTMP_PORT ? String(process.env.RTMP_PORT) : '';
const NMS_RTMP_MAP = parseOverrideMap(process.env.NMS_RTMP_MAP || '');
const NMS_NODE_MAP = parseNodeMap(process.env.NMS_NODE_MAP || '');
const HLS_VARIANTS = parseHlsVariants(process.env.HLS_VARIANTS || '');
const NMS_USERNAME = process.env.NMS_USERNAME || process.env.MEDIA_SERVER_USERNAME || 'admin';
const NMS_PASSWORD = process.env.NMS_PASSWORD || process.env.MEDIA_SERVER_PASSWORD || '';
const PUBLISH_SECRET = process.env.NMS_PUBLISH_SECRET || process.env.BRIDGE_STREAM_SECRET || '';
const SIGN_TTL_SECONDS = Math.max(30, Number(process.env.SIGN_TTL_SECONDS || 3600));
const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg';
const REQUEST_TIMEOUT_MS = Math.max(1000, Number(process.env.REQUEST_TIMEOUT_MS || 8000));

const MEDIA_NODES = (process.env.MEDIA_NODES || '')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const STREAM_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const nodeState = new Map(); // nodeUrl -> { token, lastLoginAt }
const transcodes = new Map(); // key -> { key, proc, pid, startedAt, lastSeenAt, stopping, exitCode, exitSignal, lastError, outputDir }
const cleanupTimers = new Map(); // key -> Timeout
const streamHeartbeat = new Map(); // `${nodeUrl}::${key}` -> { inBytes, lastChangeAt }
let currentActiveKeys = new Set();

function log(level, msg, extra) {
  const base = `[${new Date().toISOString()}] [${level}] ${msg}`;
  if (extra && Object.keys(extra).length > 0) {
    console.log(base, JSON.stringify(extra));
  } else {
    console.log(base);
  }
}

function md5Hex(value) {
  return crypto.createHash('md5').update(String(value), 'utf8').digest('hex');
}

function isValidStreamKey(key) {
  return typeof key === 'string' && STREAM_KEY_PATTERN.test(key);
}

function buildRtmpUrl(key) {
  const host = RTMP_PORT ? `${RTMP_HOST}:${RTMP_PORT}` : RTMP_HOST;
  const base = `rtmp://${host}/live/${key}`;
  if (!PUBLISH_SECRET) return base;
  const exp = Math.floor(Date.now() / 1000) + SIGN_TTL_SECONDS;
  const hash = md5Hex(`/live/${key}-${exp}-${PUBLISH_SECRET}`);
  return `${base}?sign=${exp}-${hash}`;
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function loginNode(nodeUrl) {
  const res = await fetchJson(`${nodeUrl}/api/v1/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: NMS_USERNAME, password: md5Hex(NMS_PASSWORD) }),
  });
  if (!res.ok) throw new Error(`login failed (${res.status})`);
  const token = res.data && res.data.data && res.data.data.token;
  if (!token || typeof token !== 'string') throw new Error('login missing token');
  const state = nodeState.get(nodeUrl) || {};
  state.token = token;
  state.lastLoginAt = Date.now();
  nodeState.set(nodeUrl, state);
  return token;
}

async function getNodeToken(nodeUrl) {
  const state = nodeState.get(nodeUrl);
  if (state && state.token) return state.token;
  return loginNode(nodeUrl);
}

function isStreamFresh(nodeUrl, stream) {
  if (!isActivePublisherStream(stream)) return false;
  const name = stream && typeof stream.name === 'string' ? stream.name : '';
  if (!isValidStreamKey(name)) return false;

  const nowMs = Date.now();
  const pub = stream.publisher || {};
  const inBytes = Number(pub.inBytes);
  const hasBytes = Number.isFinite(inBytes) && inBytes >= 0 ? inBytes : null;
  const hbKey = `${nodeUrl}::${name}`;
  const prev = streamHeartbeat.get(hbKey);

  if (hasBytes !== null) {
    if (!prev || prev.inBytes !== hasBytes) {
      streamHeartbeat.set(hbKey, { inBytes: hasBytes, lastChangeAt: nowMs });
    } else if (nowMs - prev.lastChangeAt > STREAM_STALE_MS) {
      // Bytes have not advanced within stale window - treat as stuck publisher.
      return false;
    }
  }

  return isFreshPublisherStream(stream, {
    nowMs,
    staleMs: STREAM_STALE_MS,
    startupGraceMs: STREAM_STARTUP_GRACE_MS,
  });
}

async function getStreamsFromNode(nodeUrl) {
  let token = await getNodeToken(nodeUrl);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await fetchJson(`${nodeUrl}/api/v1/streams`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401 && attempt === 0) {
      const state = nodeState.get(nodeUrl) || {};
      state.token = null;
      nodeState.set(nodeUrl, state);
      token = await loginNode(nodeUrl);
      continue;
    }
    if (!res.ok) throw new Error(`streams failed (${res.status})`);
    const streams = res.data && res.data.data && Array.isArray(res.data.data.streams)
      ? res.data.data.streams
      : [];
    const reportedNames = new Set(streams.map((s) => s && s.name).filter(Boolean));
    for (const key of streamHeartbeat.keys()) {
      if (key.startsWith(`${nodeUrl}::`)) {
        const name = key.slice(nodeUrl.length + 2);
        if (!reportedNames.has(name)) streamHeartbeat.delete(key);
      }
    }
    const active = streams.filter((s) => isStreamFresh(nodeUrl, s));
    return active
      .map((s) => (s && typeof s.name === 'string' ? s.name : ''))
      .filter((name) => isValidStreamKey(name));
  }
  return [];
}

async function discoverActiveStreams() {
  const byNode = new Map(); // key -> Set(nodeUrl)
  const errors = [];
  await Promise.all(MEDIA_NODES.map(async (nodeUrl) => {
    try {
      const names = await getStreamsFromNode(nodeUrl);
      for (const name of names) {
        if (!byNode.has(name)) byNode.set(name, new Set());
        byNode.get(name).add(nodeUrl);
      }
    } catch (err) {
      errors.push({ node: nodeUrl, error: err && err.message ? err.message : String(err) });
    }
  }));
  const sources = new Map();
  for (const [key, nodes] of byNode.entries()) {
    const existing = transcodes.get(key);
    if (existing && existing.sourceNode && nodes.has(existing.sourceNode)) {
      sources.set(key, existing.sourceNode);
    } else {
      sources.set(key, Array.from(nodes).sort()[0]);
    }
  }
  return { sources, errors };
}

function ensureOutputDir(key) {
  const dir = path.join(HLS_ROOT, key);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function clearCleanup(key) {
  const timer = cleanupTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    cleanupTimers.delete(key);
  }
}

async function cleanupOutput(key) {
  const dir = path.join(HLS_ROOT, key);
  try {
    await fsp.rm(dir, { recursive: true, force: true });
    log('info', 'cleaned hls output', { key });
  } catch (err) {
    log('warn', 'cleanup failed', { key, error: err && err.message ? err.message : String(err) });
  }
}

function scheduleCleanup(key) {
  clearCleanup(key);
  if (CLEANUP_TTL_MS <= 0) {
    cleanupOutput(key).catch(() => {});
    return;
  }
  const timer = setTimeout(() => {
    cleanupTimers.delete(key);
    cleanupOutput(key).catch(() => {});
  }, CLEANUP_TTL_MS);
  if (typeof timer.unref === 'function') timer.unref();
  cleanupTimers.set(key, timer);
}

function buildRtmpUrlForSource(key, sourceNodeUrl) {
  const rtmpBase = sourceNodeUrl ? mapNodeApiToRtmp(sourceNodeUrl, NMS_RTMP_MAP, NMS_NODE_MAP) : (RTMP_PORT ? `rtmp://${RTMP_HOST}:${RTMP_PORT}` : `rtmp://${RTMP_HOST}`);
  return buildSignedRtmpUrl(rtmpBase, key, PUBLISH_SECRET, SIGN_TTL_SECONDS);
}

function startTranscode(key, sourceNodeUrl) {
  if (!isValidStreamKey(key)) return;
  clearCleanup(key);
  const rtmpUrl = buildRtmpUrlForSource(key, sourceNodeUrl);
  const existing = transcodes.get(key);
  if (existing && existing.proc && existing.exitCode === null && !existing.stopping) {
    existing.lastSeenAt = Date.now();
    if (existing.sourceNode === sourceNodeUrl) return;
    log('info', 'restarting ffmpeg due to source change', { key, from: existing.sourceNode, to: sourceNodeUrl });
    stopTranscode(key, 'source changed');
    return; // next poll will restart with new source
  }

  const outputDir = ensureOutputDir(key);
  // Write master playlist shim for compatibility (single-variant baseline)
  try {
    const master = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=2800000\nindex.m3u8\n';
    fs.writeFileSync(path.join(outputDir, 'master.m3u8'), master, 'utf8');
  } catch (_) {}
  const outputPath = path.join(outputDir, 'index.m3u8');

  const variants = Array.isArray(HLS_VARIANTS) && HLS_VARIANTS.length > 0 ? HLS_VARIANTS : parseHlsVariants('');
  const args = [
    '-hide_banner',
    '-loglevel', process.env.FFMPEG_LOGLEVEL || 'warning',
    '-fflags', 'nobuffer',
    '-rtmp_live', 'live',
    '-i', rtmpUrl,
  ];

  if (variants.length <= 1) {
    const v = variants[0];
    args.push(
      '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
      '-vf', `scale=w=${v.width}:h=${v.height}:force_original_aspect_ratio=decrease,pad=${v.width}:${v.height}:(ow-iw)/2:(oh-ih)/2`,
      '-b:v', v.videoBitrate, '-c:a', 'aac', '-b:a', v.audioBitrate,
      '-f', 'hls', '-hls_time', '2', '-hls_list_size', '6',
      '-hls_flags', 'delete_segments+append_list+independent_segments',
      outputPath,
    );
  } else {
    const split = variants.map((_, i) => `[v${i}]`).join('');
    const filter = [`[0:v]split=${variants.length}${split}`];
    variants.forEach((v, i) => {
      filter.push(`[v${i}]scale=w=${v.width}:h=${v.height}:force_original_aspect_ratio=decrease,pad=${v.width}:${v.height}:(ow-iw)/2:(oh-ih)/2[v${i}o]`);
    });
    args.push('-filter_complex', filter.join(';'));
    variants.forEach((v, i) => {
      const playlist = i === 0 ? 'index.m3u8' : `index_${v.name}.m3u8`;
      const segPattern = i === 0 ? 'seg_%03d.ts' : `seg_${v.name}_%03d.ts`;
      args.push(
        '-map', `[v${i}o]`, '-map', '0:a?',
        '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
        '-b:v', v.videoBitrate,
        ...(v.maxrate ? ['-maxrate', v.maxrate] : []),
        ...(v.bufsize ? ['-bufsize', v.bufsize] : []),
        '-c:a', 'aac', '-b:a', v.audioBitrate,
        '-f', 'hls', '-hls_time', '2', '-hls_list_size', '6',
        '-hls_flags', 'delete_segments+append_list+independent_segments',
        '-hls_segment_filename', path.join(outputDir, segPattern),
        path.join(outputDir, playlist),
      );
    });
    // master playlist
    const masterLines = ['#EXTM3U', '#EXT-X-VERSION:3'];
    variants.forEach((v, i) => {
      const playlist = i === 0 ? 'index.m3u8' : `index_${v.name}.m3u8`;
      const bw = (parseInt(String(v.videoBitrate), 10) || 2500) * 1000 + (parseInt(String(v.audioBitrate), 10) || 128) * 1000;
      masterLines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${bw},RESOLUTION=${v.width}x${v.height},NAME="${v.name}"`);
      masterLines.push(playlist);
    });
    try { fs.writeFileSync(path.join(outputDir, 'master.m3u8'), masterLines.join('\n') + '\n', 'utf8'); } catch (_) {}
  }

  const proc = spawn(FFMPEG_BIN, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const state = {
    key,
    sourceNode: sourceNodeUrl || null,
    rtmpUrl,
    proc,
    pid: proc.pid,
    startedAt: Date.now(),
    lastSeenAt: Date.now(),
    stopping: false,
    exitCode: null,
    exitSignal: null,
    lastError: null,
    outputDir,
  };
  transcodes.set(key, state);

  proc.stderr.on('data', (buf) => {
    const text = buf.toString('utf8').trim();
    if (text) state.lastError = text.slice(-500);
  });

  proc.on('error', (err) => {
    state.lastError = err && err.message ? err.message : String(err);
    log('error', 'ffmpeg spawn error', { key, error: state.lastError });
  });

  proc.on('exit', (code, signal) => {
    state.exitCode = code;
    state.exitSignal = signal;
    state.proc = null;
    log('info', 'ffmpeg exited', { key, code, signal, stopping: state.stopping, sourceNode: state.sourceNode });
    if (!currentActiveKeys.has(key)) {
      transcodes.delete(key);
      scheduleCleanup(key);
    }
  });

  log('info', 'started ffmpeg', { key, pid: proc.pid, sourceNode: sourceNodeUrl, rtmpUrl, outputPath });
}

function stopTranscode(key, reason) {
  const state = transcodes.get(key);
  if (!state || !state.proc || state.stopping) return;
  state.stopping = true;
  log('info', 'stopping ffmpeg', { key, pid: state.pid, reason: reason || 'inactive' });
  try {
    state.proc.kill('SIGTERM');
  } catch (_) {
    // ignore
  }
  const killTimer = setTimeout(() => {
    if (state.proc) {
      try { state.proc.kill('SIGKILL'); } catch (_) { /* ignore */ }
    }
  }, 5000);
  if (typeof killTimer.unref === 'function') killTimer.unref();
}

let pollInFlight = false;
let lastPollAt = null;
let lastPollError = null;
let lastPollDiscovered = 0;

async function pollOnce() {
  if (pollInFlight) return;
  pollInFlight = true;
  try {
    if (MEDIA_NODES.length === 0) {
      lastPollError = 'MEDIA_NODES not configured';
      lastPollDiscovered = 0;
      return;
    }
    const { sources, errors } = await discoverActiveStreams();
    lastPollAt = Date.now();
    lastPollDiscovered = sources.size;
    lastPollError = errors.length > 0 ? errors.map((e) => `${e.node}: ${e.error}`).join('; ') : null;

    currentActiveKeys = new Set(sources.keys());

    for (const [key, sourceNode] of sources.entries()) {
      const state = transcodes.get(key);
      if (state) state.lastSeenAt = Date.now();
      startTranscode(key, sourceNode);
    }

    for (const [key, state] of transcodes.entries()) {
      if (!sources.has(key)) {
        stopTranscode(key, 'stream missing');
        if (!state.proc) {
          transcodes.delete(key);
          scheduleCleanup(key);
        }
      }
    }
  } catch (err) {
    lastPollError = err && err.message ? err.message : String(err);
    log('error', 'poll failed', { error: lastPollError });
  } finally {
    pollInFlight = false;
  }
}

function getStatus() {
  const active = [];
  for (const [key, state] of transcodes.entries()) {
    active.push({
      key,
      sourceNode: state.sourceNode || null,
      rtmpUrl: state.rtmpUrl || null,
      pid: state.pid,
      running: Boolean(state.proc) && state.exitCode === null && !state.stopping,
      stopping: state.stopping,
      startedAt: new Date(state.startedAt).toISOString(),
      lastSeenAt: new Date(state.lastSeenAt).toISOString(),
      exitCode: state.exitCode,
      exitSignal: state.exitSignal,
      lastError: state.lastError,
      outputDir: state.outputDir,
    });
  }
  active.sort((a, b) => a.key.localeCompare(b.key));
  return {
    ok: true,
    now: new Date().toISOString(),
    config: {
      port: PORT,
      pollIntervalMs: POLL_INTERVAL_MS,
      cleanupTtlMs: CLEANUP_TTL_MS,
      hlsRoot: HLS_ROOT,
      rtmpHost: RTMP_HOST,
      rtmpPort: RTMP_PORT,
      mediaNodes: MEDIA_NODES,
      hasNodeMap: NMS_NODE_MAP.length > 0,
      hlsVariants: HLS_VARIANTS.map((v) => v.name),
      streamStaleMs: STREAM_STALE_MS,
      streamStartupGraceMs: STREAM_STARTUP_GRACE_MS,
      hasPublishSecret: Boolean(PUBLISH_SECRET),
    },
    poll: {
      lastPollAt: lastPollAt ? new Date(lastPollAt).toISOString() : null,
      lastPollDiscovered,
      lastPollError,
      inFlight: pollInFlight,
    },
    activeCount: active.filter((x) => x.running).length,
    transcodes: active,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (req.method === 'GET' && url.pathname === '/health') {
      const status = getStatus();
      const code = MEDIA_NODES.length === 0 ? 503 : 200;
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: code === 200, active: status.activeCount, nodes: MEDIA_NODES.length }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(getStatus()));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: 'not_found' }));
  } catch (err) {
    res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'internal_error' }));
  }
});

async function shutdown(signal) {
  log('info', 'shutting down', { signal });
  try { server.close(); } catch (_) {}
  for (const [key, state] of transcodes.entries()) {
    stopTranscode(key, `shutdown:${signal}`);
  }
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

async function main() {
  await fsp.mkdir(HLS_ROOT, { recursive: true });
  server.listen(PORT, () => {
    log('info', 'hls-transcoder listening', { port: PORT, hlsRoot: HLS_ROOT, nodes: MEDIA_NODES });
  });
  await pollOnce();
  const timer = setInterval(() => {
    pollOnce().catch((err) => log('error', 'poll tick failed', { error: err && err.message ? err.message : String(err) }));
  }, POLL_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();
}

main().catch((err) => {
  log('error', 'fatal startup error', { error: err && err.message ? err.message : String(err) });
  process.exit(1);
});
