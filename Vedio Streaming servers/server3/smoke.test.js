const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('server3 env overrides and config shape', () => {
  const mod = require('./server3.js');
  assert.equal(typeof mod.applyEnvOverrides, 'function');
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
  assert.equal(cfg.rtmp.port, 1938);
  assert.equal(cfg.http.port, 8003);
  const old = process.env.NMS_AUTH_SECRET;
  try {
    process.env.NMS_AUTH_SECRET = 's3';
    const c = { auth: { secret: 'old' }, http: {}, trans: {} };
    mod.applyEnvOverrides(c);
    assert.equal(c.auth.secret, 's3');
  } finally {
    if (old === undefined) delete process.env.NMS_AUTH_SECRET; else process.env.NMS_AUTH_SECRET = old;
  }
});
