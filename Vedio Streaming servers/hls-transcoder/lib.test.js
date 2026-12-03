const test = require('node:test');
const assert = require('node:assert/strict');
const { mapNodeApiToRtmp, buildSignedRtmpUrl, pickStreamSource, isActivePublisherStream } = require('./lib');

test('mapNodeApiToRtmp maps known NMS http ports to rtmp ports', () => {
  assert.equal(mapNodeApiToRtmp('http://nms-server1:8001'), 'rtmp://nms-server1:1936');
  assert.equal(mapNodeApiToRtmp('http://nms-server2:8002'), 'rtmp://nms-server2:1937');
  assert.equal(mapNodeApiToRtmp('http://nms-server3:8003'), 'rtmp://nms-server3:1938');
});

test('mapNodeApiToRtmp honors explicit override map', () => {
  const map = { 'http://nms-server1:8001': 'rtmp://custom:9999' };
  assert.equal(mapNodeApiToRtmp('http://nms-server1:8001', map), 'rtmp://custom:9999');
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
