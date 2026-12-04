const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const socketIo = require('socket.io');

const app = express();
const server = http.createServer(app);

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'https://localhost:3000',
  'http://127.0.0.1:3000',
  'https://127.0.0.1:3000',
  'http://localhost:8448',
  'https://localhost:8448',
  'http://localhost:5173',
  'https://localhost:5173'
];

const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const corsOrigins = allowedOrigins.length > 0 ? allowedOrigins : DEFAULT_ALLOWED_ORIGINS;

function getSignalingSecret() {
  return process.env.WEBRTC_SIGNALING_SECRET || '';
}

function getJoinSecret() {
  return process.env.WEBRTC_JOIN_SECRET || '';
}

const io = socketIo(server, {
  cors: {
    origin: corsOrigins,
    methods: ['GET', 'POST']
  },
  maxHttpBufferSize: 1e6
});

// Production serves the compiled React bundle only.
const distClientDir = path.join(__dirname, 'dist', 'client');

function getStaticDir() {
  const indexPath = path.join(distClientDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error('Missing dist/client/index.html. Run npm run build before starting the server.');
  }
  return distClientDir;
}

const staticDir = getStaticDir();
app.use(express.static(staticDir, { dotfiles: 'ignore', index: 'index.html' }));

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidRoomId(value) {
  return typeof value === 'string' && /^\d{7}$/.test(value);
}

function isValidSignalPayload(data) {
  if (!isPlainObject(data)) return false;
  const keys = Object.keys(data);
  if (keys.length === 0 || keys.length > 2) return false;

  for (const key of keys) {
    if (key !== 'description' && key !== 'candidate') return false;
    const value = data[key];
    if (value !== null && value !== undefined && !isPlainObject(value)) return false;
  }

  return true;
}

function createSignalRateLimiter({ limit = 30, intervalMs = 1000 } = {}) {
  let count = 0;
  let windowStart = Date.now();
  return function allow() {
    const now = Date.now();
    if (now - windowStart >= intervalMs) {
      windowStart = now;
      count = 0;
    }
    count += 1;
    return count <= limit;
  };
}

const DEFAULT_ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

function normalizeIceServers(value) {
  if (!Array.isArray(value)) return null;
  const servers = [];
  for (const entry of value) {
    if (!isPlainObject(entry) || typeof entry.urls !== 'string' || entry.urls.trim() === '') continue;
    const server = { urls: entry.urls.trim() };
    if (typeof entry.username === 'string') server.username = entry.username;
    if (typeof entry.credential === 'string') server.credential = entry.credential;
    servers.push(server);
  }
  return servers.length > 0 ? servers : null;
}

// ICE configuration is resolved per request so deployments can change env at
// runtime without restarting the signaling server.
function getIceConfig() {
  const rawJson = process.env.ICE_SERVERS_JSON;
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      const fromArray = normalizeIceServers(parsed);
      if (fromArray) return fromArray;
      if (isPlainObject(parsed)) {
        const fromObject = normalizeIceServers(parsed.iceServers);
        if (fromObject) return fromObject;
      }
    } catch (error) {
      console.warn('Ignoring invalid ICE_SERVERS_JSON:', error && error.message);
    }
  }

  const servers = [];
  const stun = (process.env.STUN_SERVER || process.env.STUN_URL || '').trim();
  if (stun) servers.push({ urls: stun });
  else servers.push(...DEFAULT_ICE_SERVERS.map((entry) => ({ ...entry })));

  const turnUrls = (process.env.TURN_URL || process.env.TURN_URLS || '')
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean);
  const turnUsername = process.env.TURN_USERNAME || '';
  const turnCredential = process.env.TURN_CREDENTIAL || '';
  if (turnUrls.length > 0 && turnUsername && turnCredential) {
    servers.push({ urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls, username: turnUsername, credential: turnCredential });
  }

  return servers;
}

function signJoinToken(roomId, expires) {
  const secret = getJoinSecret();
  if (!secret) return '';
  return crypto.createHmac('sha256', secret).update(`${roomId}:${expires}`).digest('hex');
}

function getJoinTokenTtl() {
  const configured = Number(process.env.JOIN_TOKEN_TTL_SECONDS);
  if (!Number.isFinite(configured) || configured <= 0) return 3600;
  return Math.min(86400, Math.max(60, Math.floor(configured)));
}

function createJoinToken(roomId, { ttlSeconds = getJoinTokenTtl(), now = Date.now() } = {}) {
  if (!isValidRoomId(roomId) || !getJoinSecret()) return null;
  const expires = Math.floor(now / 1000) + Math.floor(ttlSeconds);
  return `${roomId}:${expires}:${signJoinToken(roomId, expires)}`;
}

function verifyJoinToken(token, roomId, { now = Date.now() } = {}) {
  if (!isValidRoomId(roomId) || typeof token !== 'string') return false;
  const parts = token.split(':');
  if (parts.length !== 3) return false;
  const [tokenRoom, expiresRaw, signature] = parts;
  if (tokenRoom !== roomId || !/^\d+$/.test(expiresRaw) || !/^[0-9a-f]+$/i.test(signature)) return false;
  if (Number(expiresRaw) <= Math.floor(now / 1000)) return false;
  const expected = signJoinToken(tokenRoom, Number(expiresRaw));
  if (!expected) return false;
  const actualBuffer = Buffer.from(signature.toLowerCase(), 'hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

app.get('/api/ice-config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ iceServers: getIceConfig() });
});

app.get('/api/join-token', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const roomId = typeof req.query.roomId === 'string' ? req.query.roomId : '';
  if (!isValidRoomId(roomId)) {
    return res.status(400).json({ error: 'roomId must be a 7-digit room identifier' });
  }
  if (!getJoinSecret()) return res.json({ roomId, token: null, expiresAt: null });

  const now = Date.now();
  const ttlSeconds = getJoinTokenTtl();
  const token = createJoinToken(roomId, { ttlSeconds, now });
  return res.json({ roomId, token, expiresAt: Math.floor(now / 1000) + ttlSeconds });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

function roomIdFromNamespace(name) {
  const match = /^\/(\d{7})$/.exec(String(name || ''));
  return match ? match[1] : null;
}

const roomNsp = io.of(/^\/\d{7}$/);

const MAX_PARTICIPANTS = 2;

roomNsp.use((socket, next) => {
  const roomId = roomIdFromNamespace(socket.nsp.name);
  const provided = socket.handshake && (socket.handshake.auth && socket.handshake.auth.token || socket.handshake.query && socket.handshake.query.token);
  const signalingSecret = getSignalingSecret();
  const joinSecret = getJoinSecret();

  // Legacy deployments authenticate with a single shared secret.
  if (signalingSecret && typeof provided === 'string' && provided === signalingSecret) {
    // fall through to capacity check
  } else if (!joinSecret) {
    if (signalingSecret) return next(new Error('Unauthorized'));
    // no secrets configured, allow through to capacity check
  } else {
    if (typeof provided === 'string' && verifyJoinToken(provided, roomId)) {
      // fall through to capacity check
    } else {
      return next(new Error('Unauthorized'));
    }
  }

  // Enforce 1-to-1 (max 2 participants) per room
  const currentCount = socket.nsp.sockets.size; // includes this socket
  if (currentCount >= MAX_PARTICIPANTS) {
    return next(new Error('Room is full (max 2 participants)'));
  }

  return next();
});

roomNsp.on('connection', (socket) => {
  const namespace = socket.nsp;
  console.log(`User connected to namespace: ${namespace.name}`);
  const allowSignal = createSignalRateLimiter();

  socket.broadcast.emit('message', 'A new user has joined the call.');
  socket.broadcast.emit('connected peer');

  socket.on('disconnect', () => {
    console.log(`User disconnected from namespace: ${namespace.name}`);
    socket.broadcast.emit('message', 'A user has left the call.');
    socket.broadcast.emit('disconnected peer');
  });

  socket.on('signal', (data) => {
    if (!allowSignal()) return;
    if (!isValidSignalPayload(data)) return;
    socket.broadcast.emit('signal', data);
  });

  socket.on('chat-message', (text) => {
    if (typeof text !== 'string') return;
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > 2000) return;
    socket.broadcast.emit('chat-message', trimmed);
  });
});

// Client-side routes (invite links without an extension) get the SPA shell.
// File-like paths are intentionally not rewritten so server files stay hidden.
app.get(/.*/, (req, res, next) => {
  const base = path.basename(req.path);
  if (path.extname(req.path) || base.startsWith('.')) return next();
  const candidate = path.resolve(__dirname, `.${req.path}`);
  if ((candidate === __dirname || candidate.startsWith(__dirname + path.sep)) && fs.existsSync(candidate)) return next();
  res.sendFile(path.join(staticDir, 'index.html'));
});

const PORT = Number(process.env.PORT) || 3000;

let shuttingDown = false;
let shuttingDownPromise = null;
function shutdown(signal) {
  if (shuttingDown) return shuttingDownPromise || Promise.resolve();
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);

  const forceTimer = setTimeout(() => {
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  shuttingDownPromise = new Promise((resolve) => {
    io.close(() => {
      server.close(() => {
        resolve();
      });
    });
  });
  return shuttingDownPromise;
}

function startServer(port = PORT) {
  return new Promise((resolve) => {
    server.listen(port, () => {
      const addr = server.address();
      const actualPort = addr && typeof addr === 'object' ? addr.port : port;
      console.log(`Server running at http://localhost:${actualPort}`);
      resolve(actualPort);
    });
  });
}

function stopServer() {
  shuttingDown = false;
  shuttingDownPromise = null;
  return new Promise((resolve, reject) => {
    io.close(() => {
      if (!server.listening) return resolve();
      server.close((err) => {
        if (err && err.code !== 'ERR_SERVER_NOT_RUNNING') return reject(err);
        resolve();
      });
    });
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });
}

module.exports = {
  app,
  server,
  io,
  roomNsp,
  isValidSignalPayload,
  createSignalRateLimiter,
  getIceConfig,
  createJoinToken,
  verifyJoinToken,
  getStaticDir,
  startServer,
  stopServer,
  shutdown
};
