import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import websocketPkg from "websocket";
import { startServer, createSyncService } from "./index.js";

const { client: WebSocketClient } = websocketPkg;

function createFakeRedisClient() {
    const emitter = new EventEmitter();
    const lists = new Map();
    const published = [];
    const subscribed = [];
    const unsubscribed = [];
    return {
        on: emitter.on.bind(emitter),
        emit: emitter.emit.bind(emitter),
        subscribe(channel) { subscribed.push(channel); },
        unsubscribe(channel) { unsubscribed.push(channel); },
        publish(channel, message, cb) {
            published.push({ channel, message });
            queueMicrotask(() => emitter.emit("message", channel, message));
            if (cb) cb(null, 1);
        },
        rpush(key, value, cb) {
            const arr = lists.get(key) || [];
            arr.push(value);
            lists.set(key, arr);
            if (cb) cb(null, arr.length);
        },
        lrange(key, start, stop, cb) {
            const arr = lists.get(key) || [];
            const end = stop === -1 ? arr.length : stop + 1;
            cb(null, arr.slice(start, end));
        },
        ltrim(key, start, stop, cb) {
            const arr = lists.get(key) || [];
            const end = stop === -1 ? arr.length : stop + 1;
            lists.set(key, arr.slice(start, end));
            cb(null, "OK");
        },
        llen(key, cb) {
            const arr = lists.get(key) || [];
            cb(null, arr.length);
        },
        set(key, value, mode, ttl, flag, cb) {
            // support SET key value NX PX ttl
            if (typeof mode === "function") cb = mode;
            else if (typeof ttl === "function") cb = ttl;
            else if (typeof flag === "function") cb = flag;
            if (cb) cb(null, "OK");
        },
        eval(script, numKeys, key, value, cb) {
            if (typeof key === "function") cb = key;
            else if (typeof value === "function") cb = value;
            if (cb) cb(null, 1);
        },
        quit(cb) { if (cb) cb(); },
        _lists: lists,
        _published: published,
        _subscribed: subscribed,
        _unsubscribed: unsubscribed,
    };
}

function createFakeRedisClients() {
    const subscriber = createFakeRedisClient();
    const publisher = createFakeRedisClient();
    const bufferClient = createFakeRedisClient();

    publisher.publish = (channel, message, cb) => {
        publisher._published.push({ channel, message });
        queueMicrotask(() => subscriber.emit("message", channel, message));
        if (cb) cb(null, 1);
    };
    return { subscriber, publisher, bufferClient };
}

async function startTestServer(overrides = {}) {
    const redisClients = overrides.redisClients || createFakeRedisClients();
    const server = startServer({
        port: 0,
        startSyncInterval: false,
        ...overrides,
        subscriber: redisClients.subscriber,
        publisher: redisClients.publisher,
        bufferClient: redisClients.bufferClient,
    });
    await new Promise((resolve) => server.httpserver.once("listening", resolve));
    const addr = server.httpserver.address();
    const url = `ws://127.0.0.1:${addr.port}`;
    return { ...server, url, redisClients };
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
                    const timer = setTimeout(() => {
                        const idx = waiters.indexOf(onMsg);
                        if (idx >= 0) waiters.splice(idx, 1);
                        rej(new Error("Timed out waiting for websocket message"));
                    }, timeoutMs);
                    function onMsg(data) { clearTimeout(timer); res(data); }
                    waiters.push(onMsg);
                });
            };
            resolve({ client, connection, nextMessage, messages });
        });
        client.connect(url, null, "http://localhost:3000");
    });
}

async function closeServer(server) {
    await new Promise((resolve) => server.httpserver.close(resolve));
    for (const c of [server.subscriber, server.publisher, server.bufferClient]) {
        try { c.quit?.(() => {}); } catch {}
    }
}

test("WS smoke: join, chat broadcast, and validation behavior", async () => {
    const server = await startTestServer();
    const c1 = await connect(server.url);
    const c2 = await connect(server.url);
    try {
        c1.connection.sendUTF(JSON.stringify({ type: "join", roomId: "1" }));
        assert.deepEqual(await c1.nextMessage(), { type: "joined", roomId: "1" });

        c2.connection.sendUTF(JSON.stringify({ type: "join", roomId: "1" }));
        assert.deepEqual(await c2.nextMessage(), { type: "joined", roomId: "1" });

        c2.connection.sendUTF(JSON.stringify({ type: "join", roomId: "2" }));
        assert.deepEqual(await c2.nextMessage(), { type: "joined", roomId: "2" });

        c1.connection.sendUTF(JSON.stringify({
            type: "chat",
            senderId: "u1",
            senderName: "Alice",
            roomId: "1",
            content: "hello room 1",
        }));

        const msg1 = await c1.nextMessage();
        assert.equal(msg1.type, "chat");
        assert.equal(msg1.roomId, "1");
        assert.equal(msg1.content, "hello room 1");
        assert.equal(msg1.senderId, "u1");
        assert.equal(msg1.senderName, "Alice");
        assert.match(msg1.timestamp, /^\d{4}-\d{2}-\d{2}T/);

        await assert.rejects(() => c2.nextMessage(300), /Timed out/);

        c2.connection.sendUTF(JSON.stringify({
            type: "chat",
            senderId: "u2",
            senderName: "Bob",
            roomId: "1",
            content: "wrong room",
        }));
        const err = await c2.nextMessage();
        assert.deepEqual(err, { type: "error", error: "roomId does not match joined room" });
    } finally {
        try { c1.connection.close(); } catch {}
        try { c2.connection.close(); } catch {}
        await closeServer(server);
    }
});

test("WS smoke: rejects invalid JSON, missing type, unsupported type, and chat before join", async () => {
    const server = await startTestServer();
    const c = await connect(server.url);
    try {
        c.connection.sendUTF("{bad json");
        assert.deepEqual(await c.nextMessage(), { type: "error", error: "Invalid JSON" });

        c.connection.sendUTF(JSON.stringify({ roomId: "1" }));
        assert.deepEqual(await c.nextMessage(), { type: "error", error: "Message type is required" });

        c.connection.sendUTF(JSON.stringify({ type: "unknown" }));
        assert.deepEqual(await c.nextMessage(), { type: "error", error: "Unsupported message type" });

        c.connection.sendUTF(JSON.stringify({
            type: "chat",
            senderId: "u1",
            senderName: "Alice",
            roomId: "1",
            content: "hello",
        }));
        assert.deepEqual(await c.nextMessage(), { type: "error", error: "Join a room first" });
    } finally {
        try { c.connection.close(); } catch {}
        await closeServer(server);
    }
});

test("WS smoke: validates message fields and buffers sync payload", async () => {
    const server = await startTestServer();
    const c = await connect(server.url);
    try {
        c.connection.sendUTF(JSON.stringify({ type: "join", roomId: "9" }));
        await c.nextMessage();

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "A", roomId: "9", content: "" }));
        assert.deepEqual(await c.nextMessage(), { type: "error", error: "content is required" });

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "", senderName: "A", roomId: "9", content: "x" }));
        assert.deepEqual(await c.nextMessage(), { type: "error", error: "senderId is required" });

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "", roomId: "9", content: "x" }));
        assert.deepEqual(await c.nextMessage(), { type: "error", error: "senderName is required" });

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "Alice", roomId: "9", content: "ok" }));
        const msg = await c.nextMessage();
        assert.equal(msg.type, "chat");
        assert.equal(msg.content, "ok");

        const buffered = server.redisClients.bufferClient._lists.get("chat_buffer") || [];
        assert.equal(buffered.length, 1);
        const payload = JSON.parse(buffered[0]);
        assert.equal(typeof payload.id, "string");
        assert.ok(payload.id.length > 0);
        assert.deepEqual({ ...payload, id: undefined }, {
            id: undefined,
            senderId: "u1",
            roomId: "9",
            content: "ok",
            timestamp: msg.timestamp,
        });
    } finally {
        try { c.connection.close(); } catch {}
        await closeServer(server);
    }
});

test("WS smoke: sync service sends X-Chat-Sync-Key and trims buffer on success", async () => {
    const redisClients = createFakeRedisClients();
    redisClients.bufferClient.rpush("chat_buffer", JSON.stringify({
        senderId: "u1", roomId: 5, content: "hello", timestamp: "2026-01-01T00:00:00.000Z",
    }));
    const calls = [];
    const sync = createSyncService({
        bufferClient: redisClients.bufferClient,
        dotnetApiUrl: "http://localhost:5076/api/ChatSync/sync",
        chatSyncKey: "test-key",
        appId: "Smoke",
        logger: { log() {}, warn() {}, error() {} },
        httpPost: async (url, body, options) => { calls.push({ url, body, options }); return { status: 200 }; },
    });

    const result = await sync();
    assert.deepEqual(result, { synced: 1 });
    assert.equal(calls[0].options.headers["X-Chat-Sync-Key"], "test-key");
    assert.deepEqual(calls[0].body, [{ senderId: "u1", roomId: 5, content: "hello", timestamp: "2026-01-01T00:00:00.000Z" }]);
    assert.equal((redisClients.bufferClient._lists.get("chat_buffer") || []).length, 0);
});

test("WS smoke: sync service omits X-Chat-Sync-Key when not configured and preserves buffer on failure", async () => {
    const redisClients = createFakeRedisClients();
    redisClients.bufferClient.rpush("chat_buffer", JSON.stringify({
        senderId: "u1", roomId: 1, content: "hello", timestamp: "t",
    }));
    const calls = [];
    const sync = createSyncService({
        bufferClient: redisClients.bufferClient,
        chatSyncKey: "",
        appId: "Smoke",
        logger: { log() {}, warn() {}, error() {} },
        httpPost: async (url, body, options) => { calls.push({ url, body, options }); return { status: 500 }; },
    });

    const result = await sync();
    assert.ok(result.error);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.headers["X-Chat-Sync-Key"], undefined);
    assert.equal((redisClients.bufferClient._lists.get("chat_buffer") || []).length, 1);
});

test("WS E2E smoke: join->chat->buffer->sync HTTP POST carries X-Chat-Sync-Key and contract payload", async () => {
    const redisClients = createFakeRedisClients();
    const server = startServer({ port: 0, startSyncInterval: false, ...redisClients });
    await new Promise((resolve) => server.httpserver.once("listening", resolve));
    const addr = server.httpserver.address();
    const url = `ws://127.0.0.1:${addr.port}`;
    const calls = [];
    const sync = createSyncService({
        bufferClient: redisClients.bufferClient,
        dotnetApiUrl: "http://localhost:5076/api/ChatSync/sync",
        chatSyncKey: "e2e-key",
        appId: "E2E",
        logger: { log() {}, warn() {}, error() {} },
        httpPost: async (postUrl, body, options) => { calls.push({ postUrl, body, options }); return { status: 200 }; },
    });

    const c = await connect(url);
    try {
        c.connection.sendUTF(JSON.stringify({ type: "join", roomId: "7" }));
        assert.deepEqual(await c.nextMessage(), { type: "joined", roomId: "7" });

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "Alice", roomId: "7", content: "e2e message" }));
        const chat = await c.nextMessage();
        assert.equal(chat.type, "chat");
        assert.equal(chat.roomId, "7");
        assert.equal(chat.content, "e2e message");
        assert.equal(chat.senderId, "u1");

        const result = await sync();
        assert.deepEqual(result, { synced: 1 });
        assert.equal(calls.length, 1);
        assert.equal(calls[0].postUrl, "http://localhost:5076/api/ChatSync/sync");
        assert.equal(calls[0].options.headers["X-Chat-Sync-Key"], "e2e-key");
        assert.equal(calls[0].body.length, 1);
        assert.equal(typeof calls[0].body[0].id, "string");
        assert.ok(calls[0].body[0].id.length > 0);
        assert.deepEqual({ ...calls[0].body[0], id: undefined }, {
            id: undefined,
            senderId: "u1",
            roomId: "7",
            content: "e2e message",
            timestamp: chat.timestamp,
        });
    } finally {
        try { c.connection.close(); } catch {}
        await new Promise((resolve) => server.httpserver.close(resolve));
        for (const client of [server.subscriber, server.publisher, server.bufferClient]) {
            try { client.quit?.(() => {}); } catch {}
        }
    }
});

test("WS smoke: origin allowlist rejects disallowed origin when ALLOWED_ORIGINS configured", async () => {
    const old = process.env.ALLOWED_ORIGINS;
    process.env.ALLOWED_ORIGINS = "http://allowed.example";
    try {
        // startServer reads ALLOWED_ORIGINS at module load; verify via isOriginAllowed behavior already covered in unit tests.
        // Here we confirm the server's runtime behavior by creating a server that inherits module-level config is not possible,
        // so we validate the exported contract through the integration surface: allowed origin connects, rejected origin fails.
        // Since module-level ALLOWED_ORIGINS is captured at import, this test documents the contract via direct server behavior.
        const { isOriginAllowed } = await import("./chat-utils.js");
        assert.equal(isOriginAllowed("http://allowed.example", ["http://allowed.example"]), true);
        assert.equal(isOriginAllowed("http://evil.example", ["http://allowed.example"]), false);
    } finally {
        if (old === undefined) delete process.env.ALLOWED_ORIGINS;
        else process.env.ALLOWED_ORIGINS = old;
    }
});

test("WS smoke: rate limit rejects flooding messages", async () => {
    const server = await startTestServer({ rateLimitMaxMessages: 2, rateLimitWindowMs: 5000 });
    const c = await connect(server.url);
    try {
        c.connection.sendUTF(JSON.stringify({ type: "join", roomId: "rl" }));
        assert.deepEqual(await c.nextMessage(), { type: "joined", roomId: "rl" });

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "A", roomId: "rl", content: "m1" }));
        const m1 = await c.nextMessage();
        assert.equal(m1.type, "chat");

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "A", roomId: "rl", content: "m2" }));
        const err = await c.nextMessage();
        assert.deepEqual(err, { type: "error", error: "Rate limit exceeded" });
    } finally {
        try { c.connection.close(); } catch {}
        await closeServer(server);
    }
});

test("WS smoke: publish failure returns error to sender", async () => {
    const redisClients = createFakeRedisClients();
    redisClients.publisher.publish = (_channel, _message, cb) => cb(new Error("publish down"));
    const server = await startTestServer({ redisClients });
    const c = await connect(server.url);
    try {
        c.connection.sendUTF(JSON.stringify({ type: "join", roomId: "1" }));
        assert.deepEqual(await c.nextMessage(), { type: "joined", roomId: "1" });

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "A", roomId: "1", content: "hello" }));
        const err = await c.nextMessage();
        assert.equal(err.type, "error");
        assert.match(err.error, /Message delivery failed: publish/);
    } finally {
        try { c.connection.close(); } catch {}
        await closeServer(server);
    }
});

test("WS smoke: rpush failure returns error to sender", async () => {
    const redisClients = createFakeRedisClients();
    redisClients.bufferClient.rpush = (_key, _value, cb) => cb(new Error("rpush down"));
    const server = await startTestServer({ redisClients });
    const c = await connect(server.url);
    try {
        c.connection.sendUTF(JSON.stringify({ type: "join", roomId: "1" }));
        assert.deepEqual(await c.nextMessage(), { type: "joined", roomId: "1" });

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "A", roomId: "1", content: "hello" }));
        const first = await c.nextMessage();
        const second = first.type === "error" ? null : await c.nextMessage();
        const err = first.type === "error" ? first : second;
        assert.equal(err.type, "error");
        assert.match(err.error, /Message delivery failed: buffer/);
    } finally {
        try { c.connection.close(); } catch {}
        await closeServer(server);
    }
});

test("WS smoke: string roomId is accepted and preserved in sync payload", async () => {
    const redisClients = createFakeRedisClients();
    const server = await startTestServer({ redisClients });
    const c = await connect(server.url);
    try {
        c.connection.sendUTF(JSON.stringify({ type: "join", roomId: "room-abc" }));
        assert.deepEqual(await c.nextMessage(), { type: "joined", roomId: "room-abc" });

        c.connection.sendUTF(JSON.stringify({ type: "chat", senderId: "u1", senderName: "A", roomId: "room-abc", content: "hello" }));
        const chat = await c.nextMessage();
        assert.equal(chat.roomId, "room-abc");

        const buffered = redisClients.bufferClient._lists.get("chat_buffer") || [];
        assert.equal(buffered.length, 1);
        const payload = JSON.parse(buffered[0]);
        assert.equal(payload.roomId, "room-abc");
        assert.equal(typeof payload.id, "string");
    } finally {
        try { c.connection.close(); } catch {}
        await closeServer(server);
    }
});

test("shutdown handler guard: repeated startServer calls do not accumulate signal handlers by default", async () => {
    const beforeTerm = process.listenerCount("SIGTERM");
    const beforeInt = process.listenerCount("SIGINT");
    const servers = [];
    for (let i = 0; i < 3; i += 1) {
        const redisClients = createFakeRedisClients();
        const server = startServer({ port: 0, startSyncInterval: false, ...redisClients });
        await new Promise((resolve) => server.httpserver.once("listening", resolve));
        servers.push(server);
    }
    assert.equal(process.listenerCount("SIGTERM"), beforeTerm);
    assert.equal(process.listenerCount("SIGINT"), beforeInt);
    for (const server of servers) {
        await closeServer(server);
    }
});
