const test = require('node:test');
const assert = require('node:assert/strict');
const { mapNodeApiToRtmp, buildSignedRtmpUrl, pickStreamSource, isActivePublisherStream, isFreshPublisherStream, parseNodeMap, parseHlsVariants } = require('./lib');

test('mapNodeApiToRtmp maps known NMS http ports to rtmp ports', () => {
  assert.equal(mapNodeApiToRtmp('http://nms-server1:8001'), 'rtmp://nms-server1:1936');
  assert.equal(mapNodeApiToRtmp('http://nms-server2:8002'), 'rtmp://nms-server2:1937');
  assert.equal(mapNodeApiToRtmp('http://nms-server3:8003'), 'rtmp://nms-server3:1938');
});

test('mapNodeApiToRtmp honors explicit override map', () => {
  const map = { 'http://nms-server1:8001': 'rtmp://custom:9999' };
  assert.equal(mapNodeApiToRtmp('http://nms-server1:8001', map), 'rtmp://custom:9999');
});

test('mapNodeApiToRtmp honors explicit node map array', () => {
  const nodeMap = [{ api: 'http://nms-server1:8001', rtmp: 'rtmp://nms-server1:1936' }];
  assert.equal(mapNodeApiToRtmp('http://nms-server1:8001', {}, nodeMap), 'rtmp://nms-server1:1936');
});

test('buildSignedRtmpUrl builds NMS v4 sign', () => {
  const url = buildSignedRtmpUrl('rtmp://nms-server2:1937', 'abc123', 'secret', 3600, 1000);
  assert.match(url, /^rtmp:\/\/nms-server2:1937\/live\/abc123\?sign=4600-[a-f0-9]{32}$/);
});

test('pickStreamSource keeps stable source and updates when missing', () => {
  const sources = new Map([['s1', 'http://nms-server1:8001']]);
  assert.equal(pickStreamSource('s1', sources, 'http://nms-server2:8002'), 'http://nms-server1:8001');
  assert.equal(pickStreamSource('s2', sources, 'http://nms-server2:8002'), 'http://nms-server2:8002');
});

test('isActivePublisherStream requires publisher object', () => {
  assert.equal(isActivePublisherStream({ name: 'a', publisher: { id: '1' } }), true);
  assert.equal(isActivePublisherStream({ name: 'a', publisher: null }), false);
  assert.equal(isActivePublisherStream({ name: 'a' }), false);
});

test('isFreshPublisherStream rejects stale publisher with no bytes and old createTime', () => {
  const now = 1_000_000;
  const stream = { name: 'a', publisher: { id: '1', createTime: now - 120_000, inBytes: 0 } };
  assert.equal(isFreshPublisherStream(stream, { nowMs: now, staleMs: 30_000, startupGraceMs: 15_000 }), false);
});

test('isFreshPublisherStream allows recent publisher within startup grace', () => {
  const now = 1_000_000;
  const stream = { name: 'a', publisher: { id: '1', createTime: now - 5_000, inBytes: 0 } };
  assert.equal(isFreshPublisherStream(stream, { nowMs: now, staleMs: 30_000, startupGraceMs: 15_000 }), true);
});

test('isFreshPublisherStream allows publisher with bytes', () => {
  const now = 1_000_000;
  const stream = { name: 'a', publisher: { id: '1', createTime: now - 120_000, inBytes: 1024 } };
  assert.equal(isFreshPublisherStream(stream, { nowMs: now, staleMs: 30_000, startupGraceMs: 15_000 }), true);
});

test('parseNodeMap supports array and object forms', () => {
  assert.deepEqual(parseNodeMap('[{"api":"http://a:8001","rtmp":"rtmp://a:1936"}]'), [{ api: 'http://a:8001', rtmp: 'rtmp://a:1936' }]);
  assert.deepEqual(parseNodeMap({ 'http://a:8001': 'rtmp://a:1936' }), [{ api: 'http://a:8001', rtmp: 'rtmp://a:1936' }]);
});

test('parseHlsVariants returns fallback and normalizes variants', () => {
  const fallback = parseHlsVariants('');
  assert.equal(Array.isArray(fallback), true);
  assert.equal(fallback.length >= 1, true);
  const variants = parseHlsVariants('[{"name":"720p","width":1280,"height":720,"videoBitrate":"2500k","audioBitrate":"128k"}]');
  assert.equal(variants[0].name, '720p');
});
