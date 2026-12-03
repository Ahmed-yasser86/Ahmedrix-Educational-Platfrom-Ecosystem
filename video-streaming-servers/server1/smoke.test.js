const test = require('node:test');
const assert = require('node:assert/strict');

test('bridge stream key validation accepts safe keys and rejects invalid keys', () => {
  const { isValidStreamKey, safeStreamLabel } = require('./bridge-utils');

  assert.equal(isValidStreamKey('abc123'), true);
  assert.equal(isValidStreamKey('A_Z-09'), true);
  assert.equal(isValidStreamKey('a'.repeat(64)), true);

  assert.equal(isValidStreamKey(''), false);
  assert.equal(isValidStreamKey('a'.repeat(65)), false);
  assert.equal(isValidStreamKey('bad/key'), false);
  assert.equal(isValidStreamKey('bad key'), false);
  assert.equal(isValidStreamKey(null), false);
  assert.equal(isValidStreamKey(undefined), false);

  assert.equal(safeStreamLabel('invalid/key'), 'invalid');
  assert.equal(safeStreamLabel('abcd'), '****');
  assert.equal(safeStreamLabel('secret1234'), '******1234');
});

test('applyEnvOverrides applies NMS env overrides', () => {
  const { applyEnvOverrides } = require('./server1');
  const old = { ...process.env };
  try {
    process.env.NMS_AUTH_SECRET = 'new-secret';
    process.env.NMS_ADMIN_USERNAME = 'owner';
    process.env.NMS_ADMIN_PASSWORD = 'new-pass';
    process.env.NMS_HTTP_ALLOW_ORIGIN = 'https://example.com';
    process.env.NMS_FFMPEG_PATH = '/usr/bin/ffmpeg';

    const cfg = {
      auth: { secret: 'old', jwt: { users: [{ username: 'admin', password: 'old' }] } },
      http: { allow_origin: '*' },
      trans: { ffmpeg: 'ffmpeg' },
    };
    applyEnvOverrides(cfg);

    assert.equal(cfg.auth.secret, 'new-secret');
    assert.deepEqual(cfg.auth.jwt.users, [{ username: 'owner', password: 'new-pass' }]);
    assert.equal(cfg.http.allow_origin, 'https://example.com');
    assert.equal(cfg.trans.ffmpeg, '/usr/bin/ffmpeg');
  } finally {
    for (const k of ['NMS_AUTH_SECRET', 'NMS_ADMIN_USERNAME', 'NMS_ADMIN_PASSWORD', 'NMS_HTTP_ALLOW_ORIGIN', 'NMS_FFMPEG_PATH']) {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    }
  }
});

test('applyEnvOverrides preserves defaults when env vars are unset', () => {
  const { applyEnvOverrides } = require('./server1');
  const old = { ...process.env };
  try {
    delete process.env.NMS_AUTH_SECRET;
    delete process.env.NMS_ADMIN_USERNAME;
    delete process.env.NMS_ADMIN_PASSWORD;
    delete process.env.NMS_HTTP_ALLOW_ORIGIN;
    delete process.env.NMS_FFMPEG_PATH;

    const cfg = {
      auth: { secret: 'keep', jwt: { users: [{ username: 'admin', password: 'admin123' }] } },
      http: { allow_origin: '*' },
      trans: { ffmpeg: 'ffmpeg' },
    };
    applyEnvOverrides(cfg);
    assert.equal(cfg.auth.secret, 'keep');
    assert.deepEqual(cfg.auth.jwt.users, [{ username: 'admin', password: 'admin123' }]);
    assert.equal(cfg.http.allow_origin, '*');
    assert.equal(cfg.trans.ffmpeg, 'ffmpeg');
  } finally {
    for (const k of ['NMS_AUTH_SECRET', 'NMS_ADMIN_USERNAME', 'NMS_ADMIN_PASSWORD', 'NMS_HTTP_ALLOW_ORIGIN', 'NMS_FFMPEG_PATH']) {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    }
  }
});
const fs = require('node:fs');
const path = require('node:path');

test('streaming env config: server2/server3 applyEnvOverrides behave like server1', () => {
  for (const name of ['server2', 'server3']) {
    const mod = require(path.join(__dirname, '..', name, `${name}.js`));
    assert.equal(typeof mod.applyEnvOverrides, 'function');
    const old = { ...process.env };
    try {
      process.env.NMS_AUTH_SECRET = `secret-${name}`;
      process.env.NMS_ADMIN_USERNAME = `admin-${name}`;
      process.env.NMS_ADMIN_PASSWORD = `pass-${name}`;
      process.env.NMS_HTTP_ALLOW_ORIGIN = 'https://example.test';
      process.env.NMS_FFMPEG_PATH = '/usr/bin/ffmpeg';
      const cfg = { auth: { secret: 'old', jwt: { users: [{ username: 'admin', password: 'old' }] } }, http: { allow_origin: '*' }, trans: { ffmpeg: 'ffmpeg' } };
      mod.applyEnvOverrides(cfg);
      assert.equal(cfg.auth.secret, `secret-${name}`);
      assert.deepEqual(cfg.auth.jwt.users, [{ username: `admin-${name}`, password: `pass-${name}` }]);
      assert.equal(cfg.http.allow_origin, 'https://example.test');
      assert.equal(cfg.trans.ffmpeg, '/usr/bin/ffmpeg');
    } finally {
      for (const k of ['NMS_AUTH_SECRET','NMS_ADMIN_USERNAME','NMS_ADMIN_PASSWORD','NMS_HTTP_ALLOW_ORIGIN','NMS_FFMPEG_PATH']) {
        if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
      }
    }
  }
});

test('streaming config shape: server config.json files have required keys and ports', () => {
  const servers = [
    { name: 'server1', rtmp: 1936, http: 8001 },
    { name: 'server2', rtmp: 1937, http: 8002 },
    { name: 'server3', rtmp: 1938, http: 8003 },
  ];
  for (const s of servers) {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', s.name, 'config.json'), 'utf8'));
    assert.equal(cfg.rtmp?.port, s.rtmp, `${s.name} rtmp port`);
    assert.equal(cfg.http?.port, s.http, `${s.name} http port`);
    assert.equal(typeof cfg.http?.allow_origin, 'string');
    assert.equal(typeof cfg.auth?.secret, 'string');
    assert.equal(typeof cfg.trans?.ffmpeg, 'string');
  }
});

test('LB config shape: haproxy-video.cfg has frontend/backend, expected bind and servers', () => {
  const cfgPath = path.join(__dirname, '..', 'haproxy', 'haproxy-video.cfg');
  const txt = fs.readFileSync(cfgPath, 'utf8');
  assert.match(txt, /frontend\s+live_streams/);
  assert.match(txt, /bind\s+\*:20000/);
  assert.match(txt, /backend\s+node_servers/);
  assert.match(txt, /balance\s+roundrobin/);
  assert.match(txt, /server\s+nms1\s+nms_server1:8001\s+check/);
  assert.match(txt, /server\s+nms2\s+nms_server2:8002\s+check/);
  assert.match(txt, /server\s+nms3\s+nms_server3:8003\s+check/);
  assert.match(txt, /option\s+httpchk\s+GET\s+\//);
});

test('bridge env config: allowed origins parse and defaults exist', () => {
  const bridgePath = path.join(__dirname, 'bridge.js');
  const txt = fs.readFileSync(bridgePath, 'utf8');
  assert.match(txt, /BRIDGE_ALLOWED_ORIGINS/);
  assert.match(txt, /RTMP_TARGET_HOST/);
  assert.match(txt, /RTMP_TARGET_PORT/);
  assert.match(txt, /isValidStreamKey/);
  // default origins include localhost:3000
  assert.match(txt, /http:\/\/localhost:3000/);
test("bridge key validation helper", () => {
  const { isValidStreamKey } = require("./bridge-utils");
  assert.equal(isValidStreamKey("live_1_abcdef"), true);
  assert.equal(isValidStreamKey("bad key"), false);
  assert.equal(isValidStreamKey(""), false);
});});

