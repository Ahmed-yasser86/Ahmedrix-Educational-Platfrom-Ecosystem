const { once } = require('node:events');
const { io: ioc } = require('socket.io-client');
const { startServer, stopServer } = require('./server');

async function waitForEvent(socket, event, timeoutMs = 2000) {
  return await Promise.race([
    once(socket, event).then((args) => args[0]),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs)),
  ]);
}

async function main() {
  const oldSecret = process.env.WEBRTC_SIGNALING_SECRET;
  process.env.WEBRTC_SIGNALING_SECRET = 'smoke-secret';
  const port = await startServer(0);
  const url = `http://127.0.0.1:${port}/1234567`;
  const a = ioc(url, { transports: ['websocket'], forceNew: true, auth: { token: 'smoke-secret' } });
  const b = ioc(url, { transports: ['websocket'], forceNew: true, auth: { token: 'smoke-secret' } });
  try {
    await Promise.all([waitForEvent(a, 'connect'), waitForEvent(b, 'connect')]);
    const signalPromise = waitForEvent(b, 'signal');
    a.emit('signal', { description: { type: 'offer', sdp: 'smoke' } });
    const received = await signalPromise;
    if (received?.description?.sdp !== 'smoke') throw new Error(`Unexpected signal: ${JSON.stringify(received)}`);

    // invalid should be ignored
    let gotInvalid = false;
    b.on('signal', () => { gotInvalid = true; });
    a.emit('signal', { bad: true });
    await new Promise((r) => setTimeout(r, 250));
    if (gotInvalid) throw new Error('Invalid signal was relayed');

    console.log('WEBRTC_SMOKE_OK');
  } finally {
    a.close();
    b.close();
    await stopServer();
    if (oldSecret === undefined) delete process.env.WEBRTC_SIGNALING_SECRET;
    else process.env.WEBRTC_SIGNALING_SECRET = oldSecret;
  }
}

main().catch((err) => {
  console.error('WEBRTC_SMOKE_FAILED', err);
  process.exit(1);
});
