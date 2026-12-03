const http = require('http').createServer();
const socketIo = require('socket.io');
const ffmpeg = require('fluent-ffmpeg');
const { PassThrough } = require('stream');
const crypto = require('crypto');
const { isValidStreamKey, safeStreamLabel } = require('./bridge-utils');

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'https://localhost:3000',
  'http://127.0.0.1:3000',
  'https://127.0.0.1:3000',
  'http://localhost:20000',
  'https://localhost:20000'
];

const allowedOrigins = (process.env.ALLOWED_ORIGINS || process.env.BRIDGE_ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const io = socketIo(http, {
  cors: {
    origin: allowedOrigins.length > 0 ? allowedOrigins : DEFAULT_ALLOWED_ORIGINS,
    methods: ['GET', 'POST']
  },
  maxHttpBufferSize: 1e6
});

const RTMP_TARGET_HOST = process.env.RTMP_TARGET_HOST || 'nms_server1';
const RTMP_TARGET_PORT = process.env.RTMP_TARGET_PORT || '1936';

io.on('connection', (socket) => {
  console.log('Bridge client connected');

  let ffmpegProcess = null;
  let inputStream = null;

  function stopStream() {
    if (ffmpegProcess) {
      try {
        ffmpegProcess.kill('SIGKILL');
      } catch (err) {
        console.error('FFmpeg stop error');
      }
      ffmpegProcess = null;
    }

    if (inputStream) {
      try {
        inputStream.end();
      } catch (err) {
        // ignore
      }
      inputStream = null;
    }
  }

  socket.on('start-stream', (payload) => {
    const streamKey = typeof payload === 'string' ? payload : (payload && payload.streamKey);
    const token = typeof payload === 'object' && payload ? payload.token : undefined;
    const requiredSecret = process.env.BRIDGE_STREAM_SECRET || '';

    if (requiredSecret && token !== requiredSecret) {
      socket.emit('stream-error', { message: 'Unauthorized stream start' });
      return;
    }

    if (!isValidStreamKey(streamKey)) {
      socket.emit('stream-error', { message: 'Invalid stream key' });
      return;
    }

    stopStream();
    console.log(`Starting FFmpeg for stream: ${safeStreamLabel(streamKey)}`);

    try {
      inputStream = new PassThrough();
      inputStream.on('error', () => {
        stopStream();
      });

      const publishSecret = process.env.NMS_PUBLISH_SECRET || process.env.BRIDGE_STREAM_SECRET || '';
      let rtmpUrl = `rtmp://${RTMP_TARGET_HOST}:${RTMP_TARGET_PORT}/live/${streamKey}`;
      if (publishSecret) {
        const exp = Math.floor(Date.now() / 1000) + 3600;
        const hash = crypto.createHash('md5').update(`/live/${streamKey}-${exp}-${publishSecret}`).digest('hex');
        rtmpUrl += `?sign=${exp}-${hash}`;
      }

      ffmpegProcess = ffmpeg(inputStream)
        .inputFormat('webm')
        .inputOptions(['-re'])
        .outputOptions([
          '-c:v libx264',
          '-preset ultrafast',
          '-tune zerolatency',
          '-pix_fmt yuv420p',
          '-c:a aac',
          '-f flv'
        ])
        .output(rtmpUrl)
        .on('start', () => {
          console.log('Streaming started');
        })
        .on('error', (err) => {
          const message = err && err.message ? err.message : 'Unknown ffmpeg error';
          console.error('FFmpeg error:', message.replace(/rtmp:\/\/[^\s]+/g, 'rtmp://[redacted]'));
          stopStream();
          socket.emit('stream-error', { message: 'Streaming pipeline error' });
        })
        .on('end', () => {
          stopStream();
        });

      ffmpegProcess.run();
    } catch (err) {
      console.error('Failed to start streaming pipeline');
      stopStream();
      socket.emit('stream-error', { message: 'Failed to start stream' });
    }
  });

  socket.on('video-chunk', (data) => {
    if (!inputStream || !inputStream.writable) return;
    if (!Buffer.isBuffer(data) && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) return;

    try {
      const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data);
      inputStream.write(chunk);
    } catch (err) {
      stopStream();
    }
  });

  socket.on('disconnect', () => {
    console.log('Bridge client disconnected');
    stopStream();
  });

  socket.on('error', () => {
    stopStream();
  });
});

const PORT = Number(process.env.PORT) || 3001;

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, shutting down`);

  const forceTimer = setTimeout(() => {
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  io.close(() => {
    http.close(() => {
      process.exit(0);
    });
  });
}

function startBridgeServer(port = PORT) {
  return new Promise((resolve) => {
    http.listen(port, () => {
      const addr = http.address();
      const actualPort = addr && typeof addr === 'object' ? addr.port : port;
      console.log(`Bridge server ready on port ${actualPort}`);
      resolve(actualPort);
    });
  });
}

function stopBridgeServer() {
  return new Promise((resolve, reject) => {
    io.close(() => {
      if (!http.listening) return resolve();
      http.close((err) => (err && err.code !== 'ERR_SERVER_NOT_RUNNING' ? reject(err) : resolve()));
    });
  });
}

if (require.main === module) {
  startBridgeServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = {
  isValidStreamKey,
  safeStreamLabel,
  startBridgeServer,
  stopBridgeServer,
  io,
  httpServer: http,
};

