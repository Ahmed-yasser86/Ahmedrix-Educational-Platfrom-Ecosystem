const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { io: ioc } = require('socket.io-client');
const {
  startServer,
  stopServer,
  isValidSignalPayload,
  getIceConfig,
  createJoinToken,
  verifyJoinToken,
  getStaticDir
} = require('./server');

let port;

async function waitForEvent(socket, event, timeoutMs = 2000) {
  return await Promise.race([
    once(socket, event).then((args) => args[0]),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs)),
  ]);
}

function httpGet(pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port, path: pathname }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
  });
}

function connect(url, options = {}) {
  return ioc(url, { transports: ['websocket'], forceNew: true, ...options });
}

test.before(async () => {
  port = await startServer(0);
});

test.after(async () => {
  await stopServer();
});

test('isValidSignalPayload accepts only description/candidate object payloads', () => {
  assert.equal(isValidSignalPayload({ description: { type: 'offer', sdp: 'x' } }), true);
  assert.equal(isValidSignalPayload({ candidate: { candidate: 'c' } }), true);
  assert.equal(isValidSignalPayload({ description: {}, candidate: {} }), true);
  assert.equal(isValidSignalPayload(null), false);
  assert.equal(isValidSignalPayload({}), false);
  assert.equal(isValidSignalPayload({ description: 'nope' }), false);
  assert.equal(isValidSignalPayload({ extra: {} }), false);
});

test('signaling server relays valid signals within 7-digit room namespace', async () => {
  const url = `http://127.0.0.1:${port}/1234567`;
  const a = connect(url);
  const b = connect(url);
  try {
    await Promise.all([waitForEvent(a, 'connect'), waitForEvent(b, 'connect')]);
    const joinedMsg = waitForEvent(a, 'message');
    const connectedPeer = waitForEvent(a, 'connected peer');
    await Promise.all([joinedMsg.catch(() => null), connectedPeer.catch(() => null)]);

    const signalPromise = waitForEvent(b, 'signal');
    a.emit('signal', { description: { type: 'offer', sdp: 'abc' } });
    assert.deepEqual(await signalPromise, { description: { type: 'offer', sdp: 'abc' } });
  } finally {
    a.close();
    b.close();
  }
});

test('signaling server relays chat messages without treating them as presence', async () => {
  const url = `http://127.0.0.1:${port}/2345678`;
  const a = connect(url);
  const b = connect(url);
  try {
    await Promise.all([waitForEvent(a, 'connect'), waitForEvent(b, 'connect')]);
    await Promise.all([
      waitForEvent(a, 'message').catch(() => null),
      waitForEvent(b, 'message').catch(() => null)
    ]);

    const chatPromise = waitForEvent(b, 'chat-message');
    a.emit('chat-message', 'hello-over-signaling');
    assert.equal(await chatPromise, 'hello-over-signaling');

    a.emit('chat-message', '   ');
    a.emit('chat-message', 123);
  } finally {
    a.close();
    b.close();
  }
});
test('signaling server ignores invalid signal payloads', async () => {
  const url = `http://127.0.0.1:${port}/7654321`;
  const a = connect(url);
  const b = connect(url);
  try {
    await Promise.all([waitForEvent(a, 'connect'), waitForEvent(b, 'connect')]);
    let gotSignal = false;
    b.on('signal', () => { gotSignal = true; });
    a.emit('signal', { description: 'bad' });
    a.emit('signal', { evil: {} });
    a.emit('signal', 'nope');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(gotSignal, false);
  } finally {
    a.close();
    b.close();
  }
});

test('signaling server emits attendance notifications and isolates rooms', async () => {
  const roomA = `http://127.0.0.1:${port}/2222222`;
  const roomB = `http://127.0.0.1:${port}/3333333`;
  const a1 = connect(roomA);
  const b1 = connect(roomB);
  await Promise.all([waitForEvent(a1, 'connect'), waitForEvent(b1, 'connect')]);

  const joinedMsg = waitForEvent(a1, 'message');
  const connectedPeer = waitForEvent(a1, 'connected peer');
  const a2 = connect(roomA);
  try {
    await waitForEvent(a2, 'connect');
    assert.match(String(await joinedMsg), /joined the call/i);
    await connectedPeer;

    let gotCrossRoom = false;
    b1.on('signal', () => { gotCrossRoom = true; });
    const roomSignal = waitForEvent(a2, 'signal');
    a1.emit('signal', { candidate: { candidate: 'room-a' } });
    assert.deepEqual(await roomSignal, { candidate: { candidate: 'room-a' } });
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(gotCrossRoom, false);

    const leftMsg = waitForEvent(a1, 'message');
    const disconnectedPeer = waitForEvent(a1, 'disconnected peer');
    a2.close();
    assert.match(String(await leftMsg), /left the call/i);
    await disconnectedPeer;
  } finally {
    a1.close();
    if (a2.connected) a2.close();
    b1.close();
  }
});

// ---- RTC-07: ICE configuration endpoint ------------------------------------
test('GET /api/ice-config returns a STUN fallback by default', async () => {
  const saved = { ICE_SERVERS_JSON: process.env.ICE_SERVERS_JSON, STUN_SERVER: process.env.STUN_SERVER, STUN_URL: process.env.STUN_URL, TURN_URL: process.env.TURN_URL, TURN_URLS: process.env.TURN_URLS, TURN_USERNAME: process.env.TURN_USERNAME, TURN_CREDENTIAL: process.env.TURN_CREDENTIAL };
  try {
    for (const key of Object.keys(saved)) delete process.env[key];
    const res = await httpGet('/api/ice-config');
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const data = JSON.parse(res.body);
    assert.deepEqual(data, { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    assert.deepEqual(getIceConfig(), data.iceServers);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('GET /api/ice-config honors ICE_SERVERS_JSON (array or iceServers object)', async () => {
  const saved = process.env.ICE_SERVERS_JSON;
  try {
    process.env.ICE_SERVERS_JSON = JSON.stringify([
      { urls: 'stun:example.test:3478' },
      { urls: 'turn:turn.example.test:3478', username: 'user', credential: 'pass' },
      { urls: '' }
    ]);
    const res = await httpGet('/api/ice-config');
    assert.equal(res.status, 200);
    const servers = JSON.parse(res.body).iceServers;
    assert.deepEqual(servers, [
      { urls: 'stun:example.test:3478' },
      { urls: 'turn:turn.example.test:3478', username: 'user', credential: 'pass' }
    ]);

    process.env.ICE_SERVERS_JSON = JSON.stringify({ iceServers: [{ urls: 'stun:object.test:3478' }] });
    assert.deepEqual((await httpGet('/api/ice-config')).body.includes('stun:object.test:3478'), true);
  } finally {
    if (saved === undefined) delete process.env.ICE_SERVERS_JSON;
    else process.env.ICE_SERVERS_JSON = saved;
  }
});

test('GET /api/ice-config builds STUN/TURN config from env vars', async () => {
  const saved = { ICE_SERVERS_JSON: process.env.ICE_SERVERS_JSON, STUN_SERVER: process.env.STUN_SERVER, STUN_URL: process.env.STUN_URL, TURN_URL: process.env.TURN_URL, TURN_URLS: process.env.TURN_URLS, TURN_USERNAME: process.env.TURN_USERNAME, TURN_CREDENTIAL: process.env.TURN_CREDENTIAL };
  try {
    for (const key of Object.keys(saved)) delete process.env[key];
    process.env.STUN_SERVER = 'stun:stun.example.test';
    process.env.TURN_URLS = 'turn:a.example.test,turn:b.example.test';
    process.env.TURN_USERNAME = 'u';
    process.env.TURN_CREDENTIAL = 'c';
    const servers = JSON.parse((await httpGet('/api/ice-config')).body).iceServers;
    assert.deepEqual(servers, [
      { urls: 'stun:stun.example.test' },
      { urls: ['turn:a.example.test', 'turn:b.example.test'], username: 'u', credential: 'c' }
    ]);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

// ---- RTC-08: join token endpoint and namespace authentication -------------
test('GET /api/join-token is backward-compatible when WEBRTC_JOIN_SECRET is unset', async () => {
  const savedJoin = process.env.WEBRTC_JOIN_SECRET;
  const savedSignal = process.env.WEBRTC_SIGNALING_SECRET;
  try {
    delete process.env.WEBRTC_JOIN_SECRET;
    delete process.env.WEBRTC_SIGNALING_SECRET;
    const res = await httpGet('/api/join-token?roomId=1234567');
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), { roomId: '1234567', token: null, expiresAt: null });
  } finally {
    if (savedJoin === undefined) delete process.env.WEBRTC_JOIN_SECRET; else process.env.WEBRTC_JOIN_SECRET = savedJoin;
    if (savedSignal === undefined) delete process.env.WEBRTC_SIGNALING_SECRET; else process.env.WEBRTC_SIGNALING_SECRET = savedSignal;
  }
});

test('GET /api/join-token validates roomId and issues HMAC tokens', async () => {
  const saved = process.env.WEBRTC_JOIN_SECRET;
  try {
    process.env.WEBRTC_JOIN_SECRET = 'join-secret';
    const bad = await httpGet('/api/join-token?roomId=abc');
    assert.equal(bad.status, 400);

    const res = await httpGet('/api/join-token?roomId=7654321');
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const data = JSON.parse(res.body);
    assert.equal(data.roomId, '7654321');
    assert.equal(data.token.split(':').length, 3);
    assert.equal(data.token.startsWith('7654321:'), true);
    assert.equal(verifyJoinToken(data.token, '7654321'), true);
    assert.equal(verifyJoinToken(data.token, '1111111'), false);
  } finally {
    if (saved === undefined) delete process.env.WEBRTC_JOIN_SECRET; else process.env.WEBRTC_JOIN_SECRET = saved;
  }
});

test('createJoinToken/verifyJoinToken reject tampered and expired tokens', () => {
  const saved = process.env.WEBRTC_JOIN_SECRET;
  try {
    process.env.WEBRTC_JOIN_SECRET = 'join-secret';
    const now = 1_700_000_000_000;
    const token = createJoinToken('1234567', { ttlSeconds: 60, now });
    assert.equal(verifyJoinToken(token, '1234567', { now }), true);
    assert.equal(verifyJoinToken(token, '1234567', { now: now + 61_000 }), false);
    assert.equal(verifyJoinToken(`${token}tampered`, '1234567', { now }), false);
    assert.equal(verifyJoinToken('1234567:abc:deadbeef', '1234567', { now }), false);
    delete process.env.WEBRTC_JOIN_SECRET;
    assert.equal(createJoinToken('1234567', { now }), null);
    assert.equal(verifyJoinToken(token, '1234567', { now }), false);
  } finally {
    if (saved === undefined) delete process.env.WEBRTC_JOIN_SECRET; else process.env.WEBRTC_JOIN_SECRET = saved;
  }
});

test('namespace accepts valid join token, rejects invalid/expired/wrong-room tokens', async () => {
  const savedJoin = process.env.WEBRTC_JOIN_SECRET;
  const savedSignal = process.env.WEBRTC_SIGNALING_SECRET;
  try {
    process.env.WEBRTC_JOIN_SECRET = 'join-secret';
    delete process.env.WEBRTC_SIGNALING_SECRET;
    const now = Date.now();
    const url = `http://127.0.0.1:${port}/5555555`;
    const valid = createJoinToken('5555555', { ttlSeconds: 600, now });

    const good = connect(url, { auth: { token: valid } });
    try { await waitForEvent(good, 'connect'); assert.equal(good.connected, true); } finally { good.close(); }

    for (const token of ['wrong', createJoinToken('5555555', { ttlSeconds: -100, now }), createJoinToken('6666666', { ttlSeconds: 600, now })]) {
      const bad = connect(url, { auth: { token } });
      try {
        const error = await waitForEvent(bad, 'connect_error');
        assert.match(String(error && error.message ? error.message : error), /Unauthorized/);
      } finally { bad.close(); }
    }
  } finally {
    if (savedJoin === undefined) delete process.env.WEBRTC_JOIN_SECRET; else process.env.WEBRTC_JOIN_SECRET = savedJoin;
    if (savedSignal === undefined) delete process.env.WEBRTC_SIGNALING_SECRET; else process.env.WEBRTC_SIGNALING_SECRET = savedSignal;
  }
});

test('WEBRTC_SIGNALING_SECRET remains compatible alongside WEBRTC_JOIN_SECRET', async () => {
  const savedJoin = process.env.WEBRTC_JOIN_SECRET;
  const savedSignal = process.env.WEBRTC_SIGNALING_SECRET;
  try {
    process.env.WEBRTC_JOIN_SECRET = 'join-secret';
    process.env.WEBRTC_SIGNALING_SECRET = 'legacy-secret';
    const url = `http://127.0.0.1:${port}/8888888`;
    const legacy = connect(url, { auth: { token: 'legacy-secret' } });
    try { await waitForEvent(legacy, 'connect'); assert.equal(legacy.connected, true); } finally { legacy.close(); }

    const wrong = connect(url, { auth: { token: 'not-a-token' } });
    try {
      const error = await waitForEvent(wrong, 'connect_error');
      assert.match(String(error && error.message ? error.message : error), /Unauthorized/);
    } finally { wrong.close(); }
  } finally {
    if (savedJoin === undefined) delete process.env.WEBRTC_JOIN_SECRET; else process.env.WEBRTC_JOIN_SECRET = savedJoin;
    if (savedSignal === undefined) delete process.env.WEBRTC_SIGNALING_SECRET; else process.env.WEBRTC_SIGNALING_SECRET = savedSignal;
  }
});

test('namespace is open when neither secret is configured', async () => {
  const savedJoin = process.env.WEBRTC_JOIN_SECRET;
  const savedSignal = process.env.WEBRTC_SIGNALING_SECRET;
  try {
    delete process.env.WEBRTC_JOIN_SECRET;
    delete process.env.WEBRTC_SIGNALING_SECRET;
    const socket = connect(`http://127.0.0.1:${port}/9999999`);
    try { await waitForEvent(socket, 'connect'); assert.equal(socket.connected, true); } finally { socket.close(); }
  } finally {
    if (savedJoin === undefined) delete process.env.WEBRTC_JOIN_SECRET; else process.env.WEBRTC_JOIN_SECRET = savedJoin;
    if (savedSignal === undefined) delete process.env.WEBRTC_SIGNALING_SECRET; else process.env.WEBRTC_SIGNALING_SECRET = savedSignal;
  }
});

test('signaling server rejects connection when WEBRTC_SIGNALING_SECRET is configured and token missing/wrong', async () => {
  const savedSignal = process.env.WEBRTC_SIGNALING_SECRET;
  const savedJoin = process.env.WEBRTC_JOIN_SECRET;
  try {
    process.env.WEBRTC_SIGNALING_SECRET = 'secret123';
    delete process.env.WEBRTC_JOIN_SECRET;
    const url = `http://127.0.0.1:${port}/1111111`;
    const bad = connect(url, { auth: { token: 'wrong' } });
    try {
      const err = await waitForEvent(bad, 'connect_error');
      assert.match(String(err && err.message ? err.message : err), /Unauthorized/);
    } finally { bad.close(); }

    const good = connect(url, { auth: { token: 'secret123' } });
    try {
      await waitForEvent(good, 'connect');
      assert.equal(good.connected, true);
    } finally { good.close(); }
  } finally {
    if (savedSignal === undefined) delete process.env.WEBRTC_SIGNALING_SECRET; else process.env.WEBRTC_SIGNALING_SECRET = savedSignal;
    if (savedJoin === undefined) delete process.env.WEBRTC_JOIN_SECRET; else process.env.WEBRTC_JOIN_SECRET = savedJoin;
  }
});

test('signaling server rejects unauthenticated connection when secret configured via query token too', async () => {
  const savedSignal = process.env.WEBRTC_SIGNALING_SECRET;
  const savedJoin = process.env.WEBRTC_JOIN_SECRET;
  try {
    process.env.WEBRTC_SIGNALING_SECRET = 'query-secret';
    delete process.env.WEBRTC_JOIN_SECRET;
    const url = `http://127.0.0.1:${port}/4444444`;
    const bad = connect(url, { query: { token: 'nope' } });
    try {
      const err = await waitForEvent(bad, 'connect_error');
      assert.match(String(err && err.message ? err.message : err), /Unauthorized/);
    } finally { bad.close(); }
    const good = connect(url, { query: { token: 'query-secret' } });
    try {
      await waitForEvent(good, 'connect');
      assert.equal(good.connected, true);
    } finally { good.close(); }
  } finally {
    if (savedSignal === undefined) delete process.env.WEBRTC_SIGNALING_SECRET; else process.env.WEBRTC_SIGNALING_SECRET = savedSignal;
    if (savedJoin === undefined) delete process.env.WEBRTC_JOIN_SECRET; else process.env.WEBRTC_JOIN_SECRET = savedJoin;
  }
});

// ---- Static client serving -----------------------------------------------
test('static server serves the built React client and SPA routes', async () => {
  const root = await httpGet('/');
  assert.equal(root.status, 200);

  if (getStaticDir().includes('dist')) {
    assert.match(root.body, /<div id="root"><\/div>/);
    const jsPath = /src="(\/assets\/[^"]+\.js)"/.exec(root.body)[1];
    const cssPath = /href="(\/assets\/[^"]+\.css)"/.exec(root.body)[1];
    const js = await httpGet(jsPath);
    const css = await httpGet(cssPath);
    assert.equal(js.status, 200);
    assert.match(js.body, /data-testid|WebRTC Video Room/);
    assert.equal(css.status, 200);
    assert.match(css.body, /video-surface|chat-log|:root/);
    const placeholder = await httpGet('/placeholder.png');
    assert.equal(placeholder.status, 200);
  } else {
    assert.match(root.body, /id="call-button"/);
    assert.equal((await httpGet('/screen.css')).status, 200);
  }

  const spa = await httpGet('/invite/1234567');
  assert.equal(spa.status, 200);
  assert.equal(spa.body, root.body);
});

test('static server does not expose server-side or project files', async () => {
  for (const p of ['/server.js', '/package.json', '/package-lock.json', '/server.test.js', '/smoke.js', '/.env', '/Dockerfile', '/tsconfig.json', '/vite.config.ts', '/client/src/App.tsx']) {
    const res = await httpGet(p);
    assert.notEqual(res.status, 200, `${p} should not be served with 200`);
    assert.doesNotMatch(res.body, /express\.static|"name"\s*:\s*"mywebrtc"|node:test|defineConfig/);
  }
});

// ---- 1-to-1 room capacity --------------------------------------------------
test('room rejects 3rd participant when 2 are already active', async () => {
  const url = `http://127.0.0.1:${port}/7000001`;
  const a = connect(url);
  const b = connect(url);
  await Promise.all([waitForEvent(a, 'connect'), waitForEvent(b, 'connect')]);
  try {
    const c = connect(url);
    try {
      const err = await waitForEvent(c, 'connect_error');
      assert.match(String(err && err.message ? err.message : err), /full|max 2|Room is full/i);
    } finally {
      c.close();
    }
  } finally {
    a.close();
    b.close();
  }
});

test('room allows rejoin after a participant leaves (slot freed)', async () => {
  const url = `http://127.0.0.1:${port}/7000002`;
  const a = connect(url);
  const b = connect(url);
  await Promise.all([waitForEvent(a, 'connect'), waitForEvent(b, 'connect')]);

  // b leaves
  const left = waitForEvent(a, 'disconnected peer');
  b.close();
  await left;
  await new Promise((r) => setTimeout(r, 150));

  // c should be able to join now
  const c = connect(url);
  try {
    await waitForEvent(c, 'connect');
    assert.equal(c.connected, true);
  } finally {
    c.close();
    a.close();
  }
});

test('rejected 3rd user can join later when a slot opens', async () => {
  const url = `http://127.0.0.1:${port}/7000003`;
  const a = connect(url);
  const b = connect(url);
  await Promise.all([waitForEvent(a, 'connect'), waitForEvent(b, 'connect')]);

  const c1 = connect(url);
  try {
    const err = await waitForEvent(c1, 'connect_error');
    assert.match(String(err && err.message ? err.message : err), /full|max 2/i);
  } finally {
    c1.close();
  }

  // free a slot
  const left = waitForEvent(a, 'disconnected peer');
  b.close();
  await left;
  await new Promise((r) => setTimeout(r, 150));

  const c2 = connect(url);
  try {
    await waitForEvent(c2, 'connect');
    assert.equal(c2.connected, true);
  } finally {
    c2.close();
    a.close();
  }
});

test('capacity limit is per-room and does not block other rooms', async () => {
  const roomA = `http://127.0.0.1:${port}/7000004`;
  const roomB = `http://127.0.0.1:${port}/7000005`;
  const a1 = connect(roomA);
  const a2 = connect(roomA);
  await Promise.all([waitForEvent(a1, 'connect'), waitForEvent(a2, 'connect')]);
  try {
    // room A is full
    const a3 = connect(roomA);
    try {
      const err = await waitForEvent(a3, 'connect_error');
      assert.match(String(err && err.message ? err.message : err), /full|max 2/i);
    } finally { a3.close(); }

    // room B should still accept 2 users
    const b1 = connect(roomB);
    const b2 = connect(roomB);
    try {
      await Promise.all([waitForEvent(b1, 'connect'), waitForEvent(b2, 'connect')]);
      assert.equal(b1.connected, true);
      assert.equal(b2.connected, true);
    } finally { b1.close(); b2.close(); }
  } finally {
    a1.close();
    a2.close();
  }
});

test('participant can leave and rejoin same room as the second slot', async () => {
  const url = `http://127.0.0.1:${port}/7000006`;
  const a = connect(url);
  const b = connect(url);
  await Promise.all([waitForEvent(a, 'connect'), waitForEvent(b, 'connect')]);

  // b leaves and rejoins
  const left = waitForEvent(a, 'disconnected peer');
  b.close();
  await left;
  await new Promise((r) => setTimeout(r, 150));

  const b2 = connect(url);
  try {
    await waitForEvent(b2, 'connect');
    assert.equal(b2.connected, true);
    // room should now be full again
    const c = connect(url);
    try {
      const err = await waitForEvent(c, 'connect_error');
      assert.match(String(err && err.message ? err.message : err), /full|max 2/i);
    } finally { c.close(); }
  } finally {
    b2.close();
    a.close();
  }
});
