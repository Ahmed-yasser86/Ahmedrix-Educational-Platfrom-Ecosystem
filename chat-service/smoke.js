import { EventEmitter } from "node:events";
import websocketPkg from "websocket";
import { startServer, createSyncService } from "./index.js";

const { client: WebSocketClient } = websocketPkg;

function createFakeRedisClient() {
  const emitter = new EventEmitter();
  const lists = new Map();
  return {
    on: emitter.on.bind(emitter),
    emit: emitter.emit.bind(emitter),
    subscribe() {},
    unsubscribe() {},
    publish(channel, message, cb) { queueMicrotask(() => emitter.emit("message", channel, message)); if (cb) cb(null, 1); },
    rpush(key, value, cb) { const arr = lists.get(key) || []; arr.push(value); lists.set(key, arr); if (cb) cb(null, arr.length); },
    set(key, value, mode, ttl, flag, cb) { if (typeof mode === 'function') { cb = mode; } else if (typeof ttl === 'function') { cb = ttl; } else if (typeof flag === 'function') { cb = flag; } if (cb) cb(null, 'OK'); },
    eval(script, numKeys, key, value, cb) { if (cb) cb(null, 1); },
    lrange(key, start, stop, cb) { const arr = lists.get(key) || []; const end = stop === -1 ? arr.length : stop + 1; cb(null, arr.slice(start, end)); },
    ltrim(key, start, stop, cb) { const arr = lists.get(key) || []; const end = stop === -1 ? arr.length : stop + 1; lists.set(key, arr.slice(start, end)); cb(null, "OK"); },
    llen(key, cb) { cb(null, (lists.get(key) || []).length); },
    quit(cb) { cb?.(); },
    _lists: lists,
  };
}

function createFakeRedisClients() {
  const subscriber = createFakeRedisClient();
  const publisher = createFakeRedisClient();
  const bufferClient = createFakeRedisClient();
  publisher.publish = (channel, message, cb) => {
    publisher._published = publisher._published || [];
    publisher._published.push({ channel, message });
    queueMicrotask(() => subscriber.emit("message", channel, message));
    if (cb) cb(null, 1);
  };
  return { subscriber, publisher, bufferClient };
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const client = new WebSocketClient();
    client.on("connectFailed", reject);
    client.on("connect", (connection) => {
      const messages = [];
      const waiters = [];
      connection.on("message", (msg) => {
        if (msg.type !== "utf8") return;
        const data = JSON.parse(msg.utf8Data);
        const waiter = waiters.shift();
        if (waiter) waiter(data);
        else messages.push(data);
      });
      const nextMessage = (timeoutMs = 2000) => {
        if (messages.length > 0) return Promise.resolve(messages.shift());
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error("Timed out waiting for websocket message")), timeoutMs);
          waiters.push((data) => { clearTimeout(timer); res(data); });
        });
      };
      resolve({ client, connection, nextMessage });
    });
    client.connect(url, null, "http://localhost:3000");
  });
}

async function main() {
  const redisClients = createFakeRedisClients();
  const server = startServer({ port: 0, startSyncInterval: false, ...redisClients });
  await new Promise((resolve) => server.httpserver.once("listening", resolve));
  const { port } = server.httpserver.address();
  const url = `ws://127.0.0.1:${port}`;
  const syncCalls = [];
  const sync = createSyncService({
    bufferClient: redisClients.bufferClient,
    dotnetApiUrl: "http://localhost:5076/api/ChatSync/sync",
    chatSyncKey: "smoke-key",
    appId: "Smoke",
    logger: { log() {}, warn() {}, error() {} },
    httpPost: async (postUrl, body, options) => { syncCalls.push({ url: postUrl, body, options }); return { status: 200 }; },
  });

  const c = await connect(url);
  try {
    c.connection.sendUTF(JSON.stringify({ type: "join", roomId: "42" }));
    const joined = await c.nextMessage();
    if (joined.type !== "joined" || joined.roomId !== "42") throw new Error(`Unexpected join response: ${JSON.stringify(joined)}`);

    c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "Alice", roomId: "42", content: "smoke hello" }));
    const chat = await c.nextMessage();
    if (chat.type !== "chat" || chat.content !== "smoke hello") throw new Error(`Unexpected chat response: ${JSON.stringify(chat)}`);

    const result = await sync();
    if (result.synced !== 1) throw new Error(`Expected synced=1, got ${JSON.stringify(result)}`);
    if (syncCalls.length !== 1) throw new Error(`Expected 1 sync call, got ${syncCalls.length}`);
    if (syncCalls[0].options.headers["X-Chat-Sync-Key"] !== "smoke-key") throw new Error("Missing/incorrect X-Chat-Sync-Key");
    if (syncCalls[0].body[0].roomId !== "42" || syncCalls[0].body[0].content !== "smoke hello") throw new Error(`Unexpected sync payload: ${JSON.stringify(syncCalls[0].body)}`);
    if (typeof syncCalls[0].body[0].id !== "string" || !syncCalls[0].body[0].id) throw new Error(`Missing sync payload id: ${JSON.stringify(syncCalls[0].body[0])}`);

    console.log("CHAT_SMOKE_OK");
  } finally {
    try { c.connection.close(); } catch {}
    await new Promise((resolve) => server.httpserver.close(resolve));
    for (const client of [server.subscriber, server.publisher, server.bufferClient]) {
      try { client.quit?.(() => {}); } catch {}
    }
  }
}

main().catch((err) => {
  console.error("CHAT_SMOKE_FAILED", err);
  process.exit(1);
});
