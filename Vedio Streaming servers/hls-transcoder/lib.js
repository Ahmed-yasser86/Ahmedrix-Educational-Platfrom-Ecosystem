const crypto = require('crypto');

function parseOverrideMap(input) {
  if (!input) return {};
  if (typeof input === 'object') return input;
  try { return JSON.parse(input); } catch { return {}; }
}

function mapNodeApiToRtmp(nodeApiUrl, overrideMap) {
  const overrides = parseOverrideMap(overrideMap);
  if (overrides[nodeApiUrl]) return String(overrides[nodeApiUrl]).replace(/\/+$/, '');
  const u = new URL(nodeApiUrl);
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

module.exports = { mapNodeApiToRtmp, buildSignedRtmpUrl, pickStreamSource, parseOverrideMap, isActivePublisherStream };
