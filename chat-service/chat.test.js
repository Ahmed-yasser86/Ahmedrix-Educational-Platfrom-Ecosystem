import test from "node:test";
import assert from "node:assert/strict";
import {
    createRateLimiter,
    createSyncPayload,
    isOriginAllowed,
    normalizeRoomId,
    parseJsonMessage,
    toSyncRoomId,
    validateChatMessage,
    validateJoinMessage,
} from "./chat-utils.js";
import { createSyncService } from "./index.js";

function createFakeBufferClient({ items = [], llen = items.length, lockAcquireResult = "OK" } = {}) {
    const calls = { lrange: [], ltrim: [], llen: [], set: [], eval: [] };
    return {
        calls,
        lrange(_key, start, stop, cb) {
            calls.lrange.push([_key, start, stop]);
            cb(null, items);
        },
        ltrim(_key, start, stop, cb) {
            calls.ltrim.push([_key, start, stop]);
            cb(null, "OK");
        },
        llen(_key, cb) {
            calls.llen.push([_key]);
            cb(null, llen);
        },
        set(key, value, mode, ttl, flag, cb) {
            calls.set.push([key, value, mode, ttl, flag]);
            cb(null, lockAcquireResult);
        },
        eval(script, numKeys, key, value, cb) {
            calls.eval.push([script, numKeys, key, value]);
            cb(null, 1);
        },
    };
}

test("parseJsonMessage accepts valid JSON objects", () => {
    const result = parseJsonMessage('{"type":"join","roomId":"1"}');
    assert.equal(result.ok, true);
    assert.deepEqual(result.data, { type: "join", roomId: "1" });
});

test("parseJsonMessage rejects invalid JSON", () => {
    const result = parseJsonMessage("{bad json");
    assert.equal(result.ok, false);
    assert.match(result.error, /Invalid JSON/);
});

test("parseJsonMessage rejects non-object payloads", () => {
    assert.equal(parseJsonMessage("[]").ok, false);
    assert.equal(parseJsonMessage('"hello"').ok, false);
    assert.equal(parseJsonMessage("null").ok, false);
});

test("normalizeRoomId trims strings and accepts integers", () => {
    assert.equal(normalizeRoomId(" 42 "), "42");
    assert.equal(normalizeRoomId(7), "7");
    assert.equal(normalizeRoomId(""), null);
    assert.equal(normalizeRoomId({}), null);
});

test("toSyncRoomId keeps room IDs as strings for sync contract compatibility", () => {
    assert.equal(toSyncRoomId("12"), "12");
    assert.equal(toSyncRoomId(12), "12");
    assert.equal(toSyncRoomId("general"), "general");
});

test("validateJoinMessage requires roomId", () => {
    assert.equal(validateJoinMessage({ type: "join" }).ok, false);
    assert.deepEqual(validateJoinMessage({ type: "join", roomId: "room-1" }), {
        ok: true,
        roomId: "room-1",
    });
});

test("validateChatMessage rejects missing/invalid fields", () => {
    assert.equal(validateChatMessage({ type: "chat", roomId: "1", senderName: "A", content: "hi" }).ok, false);
    assert.equal(validateChatMessage({ type: "chat", senderId: "u1", roomId: "1", senderName: "A", content: "" }).ok, false);
    assert.equal(validateChatMessage({ type: "chat", senderId: "u1", roomId: "1", senderName: "", content: "hi" }).ok, false);
});

test("validateChatMessage enforces content length", () => {
    const result = validateChatMessage({
        type: "chat",
        senderId: "u1",
        senderName: "Alice",
        roomId: "1",
        content: "x".repeat(11),
    }, { maxContentLength: 10 });

    assert.equal(result.ok, false);
    assert.match(result.error, /content is too long/);
});

test("validateChatMessage returns normalized message", () => {
    const result = validateChatMessage({
        type: "chat",
        senderId: " u1 ",
        senderName: " Alice ",
        roomId: " 5 ",
        content: "hello",
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.message, {
        senderId: "u1",
        senderName: "Alice",
        roomId: "5",
        content: "hello",
    });
});

test("createSyncPayload formats message for .NET sync endpoint with string roomId and id", () => {
    const payload = createSyncPayload({
        senderId: "u1",
        senderName: "Alice",
        roomId: "5",
        content: "hello",
    }, "2026-01-01T00:00:00.000Z");

    assert.equal(typeof payload.id, "string");
    assert.ok(payload.id.length > 0);
    assert.deepEqual({ ...payload, id: undefined }, {
        id: undefined,
        senderId: "u1",
        roomId: "5",
        content: "hello",
        timestamp: "2026-01-01T00:00:00.000Z",
    });
});

test("isOriginAllowed supports wildcard and explicit allowlists", () => {
    assert.equal(isOriginAllowed("http://localhost:3000", ["*"]), true);
    assert.equal(isOriginAllowed("http://localhost:3000", ["http://localhost:3000"]), true);
    assert.equal(isOriginAllowed("http://evil.example", ["http://localhost:3000"]), false);
    assert.equal(isOriginAllowed(undefined, ["http://localhost:3000"]), false);
});

test("createSyncService posts buffered messages with sync key and trims on success", async () => {
    const buffered = [
        JSON.stringify({ senderId: "u1", roomId: 1, content: "hi", timestamp: "2026-01-01T00:00:00.000Z" }),
    ];
    const bufferClient = createFakeBufferClient({ items: buffered, llen: 1 });
    const calls = [];
    const syncToDotNet = createSyncService({
        bufferClient,
        dotnetApiUrl: "http://dotnet-api:5076/api/ChatSync/sync",
        chatSyncKey: "secret-key",
        appId: "Test",
        logger: { log() {}, warn() {}, error() {} },
        httpPost: async (url, body, options) => {
            calls.push({ url, body, options });
            return { status: 200 };
        },
    });

    const result = await syncToDotNet();

    assert.deepEqual(result, { synced: 1 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://dotnet-api:5076/api/ChatSync/sync");
    assert.equal(calls[0].options.headers["X-Chat-Sync-Key"], "secret-key");
    assert.deepEqual(bufferClient.calls.ltrim, [["chat_buffer", 1, -1]]);
});

test("createSyncService skips trim when buffer length changed during sync", async () => {
    const buffered = [JSON.stringify({ senderId: "u1", roomId: 1, content: "hi", timestamp: "t" })];
    const bufferClient = createFakeBufferClient({ items: buffered, llen: 0 });
    const syncToDotNet = createSyncService({
        bufferClient,
        appId: "Test",
        logger: { log() {}, warn() {}, error() {} },
        httpPost: async () => ({ status: 200 }),
    });

    const result = await syncToDotNet();

    assert.deepEqual(result, { skipped: true, reason: "buffer_changed" });
    assert.deepEqual(bufferClient.calls.ltrim, []);
});

test("createSyncService prevents overlapping sync runs", async () => {
    const buffered = [JSON.stringify({ senderId: "u1", roomId: 1, content: "hi", timestamp: "t" })];
    const bufferClient = createFakeBufferClient({ items: buffered, llen: 1 });
    let resolvePost;
    const postPromise = new Promise((resolve) => { resolvePost = resolve; });
    let postCalls = 0;
    const syncToDotNet = createSyncService({
        bufferClient,
        appId: "Test",
        logger: { log() {}, warn() {}, error() {} },
        httpPost: async () => {
            postCalls += 1;
            return postPromise;
        },
    });

    const first = syncToDotNet();
    const second = await syncToDotNet();

    assert.deepEqual(second, { skipped: true, reason: "in_progress" });
    resolvePost({ status: 200 });
    const firstResult = await first;
    assert.deepEqual(firstResult, { synced: 1 });
    assert.equal(postCalls, 1);
});

test("createRateLimiter enforces a fixed message window", () => {
    const limiter = createRateLimiter({ maxMessages: 2, windowMs: 1000 });
    assert.deepEqual(limiter.check(0), { allowed: true, remaining: 1, limit: 2, windowMs: 1000 });
    assert.deepEqual(limiter.check(10), { allowed: true, remaining: 0, limit: 2, windowMs: 1000 });
    assert.deepEqual(limiter.check(20), { allowed: false, retryAfterMs: 980, limit: 2, windowMs: 1000 });
    assert.deepEqual(limiter.check(1000), { allowed: true, remaining: 1, limit: 2, windowMs: 1000 });
});

test("createSyncService acquires and releases a distributed sync lock", async () => {
    const buffered = [JSON.stringify({ id: "m1", senderId: "u1", roomId: "1", content: "hi", timestamp: "t" })];
    const bufferClient = createFakeBufferClient({ items: buffered, llen: 1 });
    const lockCalls = [];
    bufferClient.set = (key, value, mode, ttl, flag, cb) => {
        lockCalls.push({ op: "set", key, value, mode, ttl, flag });
        cb(null, "OK");
    };
    bufferClient.eval = (script, numKeys, key, value, cb) => {
        lockCalls.push({ op: "eval", script, numKeys, key, value });
        cb(null, 1);
    };
    const syncToDotNet = createSyncService({
        bufferClient,
        appId: "Test",
        logger: { log() {}, warn() {}, error() {} },
        httpPost: async () => ({ status: 200 }),
    });

    const result = await syncToDotNet();
    assert.deepEqual(result, { synced: 1 });
    assert.equal(lockCalls[0].op, "set");
    assert.equal(lockCalls[0].key, "chat_sync_lock");
    assert.equal(lockCalls[0].mode, "PX");
    assert.equal(lockCalls[0].flag, "NX");
    assert.equal(lockCalls.at(-1).op, "eval");
});

test("createSyncService skips when distributed sync lock is held", async () => {
    const buffered = [JSON.stringify({ id: "m1", senderId: "u1", roomId: "1", content: "hi", timestamp: "t" })];
    const bufferClient = createFakeBufferClient({ items: buffered, llen: 1 });
    bufferClient.set = (_key, _value, _mode, _ttl, _flag, cb) => cb(null, null);
    let postCalls = 0;
    const syncToDotNet = createSyncService({
        bufferClient,
        appId: "Test",
        logger: { log() {}, warn() {}, error() {} },
        httpPost: async () => { postCalls += 1; return { status: 200 }; },
    });

    const result = await syncToDotNet();
    assert.deepEqual(result, { skipped: true, reason: "locked" });
    assert.equal(postCalls, 0);
    assert.deepEqual(bufferClient.calls.lrange, []);
});
