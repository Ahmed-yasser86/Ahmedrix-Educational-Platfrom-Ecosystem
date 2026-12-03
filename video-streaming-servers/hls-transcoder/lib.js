const crypto = require('crypto');

function parseOverrideMap(input) {
  if (!input) return {};
  if (typeof input === 'object' && !Array.isArray(input)) return input;
  try {
    const parsed = JSON.parse(input);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function parseNodeMap(input) {
  if (!input) return [];
  let parsed = input;
  if (typeof input === 'string') {
    try { parsed = JSON.parse(input); } catch { return []; }
  }
  if (Array.isArray(parsed)) {
    return parsed
      .filter((x) => x && typeof x === 'object')
      .map((x) => ({ api: String(x.api || '').replace(/\/+$/, ''), rtmp: String(x.rtmp || '').replace(/\/+$/, '') }))
      .filter((x) => x.api && x.rtmp);
  }
  if (parsed && typeof parsed === 'object') {
    return Object.entries(parsed).map(([api, rtmp]) => ({ api: String(api).replace(/\/+$/, ''), rtmp: String(rtmp).replace(/\/+$/, '') })).filter((x) => x.api && x.rtmp);
  }
  return [];
}

function mapNodeApiToRtmp(nodeApiUrl, overrideMap, nodeMap) {
  const api = String(nodeApiUrl || '').replace(/\/+$/, '');
  const nodes = parseNodeMap(nodeMap);
  const explicit = nodes.find((n) => n.api === api);
  if (explicit) return explicit.rtmp;
  const overrides = parseOverrideMap(overrideMap);
  if (overrides[api]) return String(overrides[api]).replace(/\/+$/, '');
  const u = new URL(api);
  const httpPort = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
  let rtmpPort = 1935;
  if (httpPort >= 8001 && httpPort <= 8099) rtmpPort = 1936 + (httpPort - 8001);
  else if (httpPort === 80 || httpPort === 443) rtmpPort = 1935;
  return `rtmp://${u.hostname}:${rtmpPort}`;
}

function buildSignedRtmpUrl(rtmpBase, key, secret, ttlSeconds = 3600, nowSeconds = Math.floor(Date.now() / 1000)) {
  const base = `${String(rtmpBase).replace(/\/+$/, '')}/live/${key}`;
  if (!secret) return base;
  const exp = Math.floor(nowSeconds) + Math.max(30, Number(ttlSeconds || 3600));
  const hash = crypto.createHash('md5').update(`/live/${key}-${exp}-${secret}`, 'utf8').digest('hex');
  return `${base}?sign=${exp}-${hash}`;
}

function pickStreamSource(key, currentSources, discoveredNode) {
  if (currentSources && currentSources.has(key)) return currentSources.get(key);
  return discoveredNode;
}

function isActivePublisherStream(stream) {
  return Boolean(stream && typeof stream === 'object' && stream.publisher && typeof stream.publisher === 'object');
}

function isFreshPublisherStream(stream, opts = {}) {
  if (!isActivePublisherStream(stream)) return false;
  const pub = stream.publisher || {};
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const staleMs = Math.max(1000, Number(opts.staleMs || 30_000));
  const startupGraceMs = Math.max(0, Number(opts.startupGraceMs || 15_000));
  const inBytes = Number(pub.inBytes);
  const hasBytes = Number.isFinite(inBytes) && inBytes > 0;
  const createTime = Number(pub.createTime);
  const hasCreateTime = Number.isFinite(createTime) && createTime > 0;
  const ageMs = hasCreateTime ? Math.max(0, nowMs - createTime) : null;
  if (hasBytes) return true;
  if (ageMs !== null && ageMs <= startupGraceMs) return true;
  if (ageMs !== null && ageMs > staleMs) return false;
  return false;
}

function parseHlsVariants(input) {
  const fallback = [{ name: 'source', width: 1280, height: 720, videoBitrate: '2500k', audioBitrate: '128k' }];
  if (!input) return fallback;
  let parsed = input;
  if (typeof input === 'string') {
    try { parsed = JSON.parse(input); } catch { return fallback; }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return fallback;
  const variants = parsed.map((v, i) => ({
    name: String(v.name || `v${i}`).replace(/[^A-Za-z0-9_-]/g, '') || `v${i}`,
    width: Math.max(160, Number(v.width || 1280)),
    height: Math.max(120, Number(v.height || 720)),
    videoBitrate: String(v.videoBitrate || '2500k'),
    audioBitrate: String(v.audioBitrate || '128k'),
    maxrate: v.maxrate ? String(v.maxrate) : undefined,
    bufsize: v.bufsize ? String(v.bufsize) : undefined,
  }));
  return variants.length > 0 ? variants : fallback;
}

module.exports = { mapNodeApiToRtmp, buildSignedRtmpUrl, pickStreamSource, parseOverrideMap, parseNodeMap, isActivePublisherStream, isFreshPublisherStream, parseHlsVariants };
