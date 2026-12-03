import http from "http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ws from "websocket";
import redis from "redis";
import axios from "axios";
import { randomUUID } from "node:crypto";
import {
    createRateLimiter,
    createSyncPayload,
    DEFAULT_MAX_CONTENT_LENGTH,
    DEFAULT_MAX_ROOM_ID_LENGTH,
    DEFAULT_MAX_SENDER_ID_LENGTH,
    DEFAULT_MAX_SENDER_NAME_LENGTH,
    DEFAULT_RATE_LIMIT_MAX_MESSAGES,
    DEFAULT_RATE_LIMIT_WINDOW_MS,
    isOriginAllowed,
    parseJsonMessage,
    validateChatMessage,
    validateJoinMessage,
} from "./chat-utils.js";

const APPID = process.env.APPID || "Server1";
const PORT = Number(process.env.PORT) || 8080;
const REDIS_HOST = process.env.REDIS_HOST || "chat_redis";
const REDIS_PORT = Number(process.env.REDIS_PORT) || 6379;
const DOTNET_API_URL = process.env.DOTNET_API_URL || "http://dotnet-api:5076/api/ChatSync/sync";
const CHAT_SYNC_KEY = process.env.CHAT_SYNC_KEY || "";
const SYNC_INTERVAL_MS = Math.max(1000, Number(process.env.SYNC_INTERVAL_MS) || 60000);
const MAX_CONTENT_LENGTH = Math.max(1, Number(process.env.MAX_CONTENT_LENGTH) || DEFAULT_MAX_CONTENT_LENGTH);
const MAX_SENDER_NAME_LENGTH = Math.max(1, Number(process.env.MAX_SENDER_NAME_LENGTH) || DEFAULT_MAX_SENDER_NAME_LENGTH);
const MAX_SENDER_ID_LENGTH = Math.max(1, Number(process.env.MAX_SENDER_ID_LENGTH) || DEFAULT_MAX_SENDER_ID_LENGTH);
const MAX_ROOM_ID_LENGTH = Math.max(1, Number(process.env.MAX_ROOM_ID_LENGTH) || DEFAULT_MAX_ROOM_ID_LENGTH);
const RATE_LIMIT_MAX_MESSAGES = Math.max(1, Number(process.env.RATE_LIMIT_MAX_MESSAGES) || DEFAULT_RATE_LIMIT_MAX_MESSAGES);
const RATE_LIMIT_WINDOW_MS = Math.max(1, Number(process.env.RATE_LIMIT_WINDOW_MS) || DEFAULT_RATE_LIMIT_WINDOW_MS);
const SYNC_LOCK_KEY = process.env.SYNC_LOCK_KEY || "chat_sync_lock";
const SYNC_LOCK_TTL_MS = Math.max(1000, Number(process.env.SYNC_LOCK_TTL_MS) || 30000);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "*")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

const MESSAGE_LIMITS = {
    maxContentLength: MAX_CONTENT_LENGTH,
    maxSenderNameLength: MAX_SENDER_NAME_LENGTH,
    maxSenderIdLength: MAX_SENDER_ID_LENGTH,
    maxRoomIdLength: MAX_ROOM_ID_LENGTH,
};

function sendJson(connection, payload) {
    if (connection.connected) {
        connection.sendUTF(JSON.stringify(payload));
    }
}

function createRedisClients() {
    const redisConfig = {
        host: REDIS_HOST,
        port: REDIS_PORT,
        retry_strategy: (options) => {
            if (options.error && options.error.code === "ECONNREFUSED") {
                console.error(`[${APPID}] Redis refused connection. Retrying...`);
            }
            return Math.min(options.attempt * 100, 3000);
        },
    };

    const subscriber = redis.createClient(redisConfig);
    const publisher = redis.createClient(redisConfig);
    const bufferClient = redis.createClient(redisConfig);

    for (const [name, client] of [["Sub", subscriber], ["Pub", publisher], ["Buffer", bufferClient]]) {
        client.on("error", (err) => console.error(`[${APPID}] Redis ${name} Error:`, err));
    }

    return { subscriber, publisher, bufferClient };
}

function lrangeAsync(client, key, start, stop) {
    return new Promise((resolve, reject) => {
        client.lrange(key, start, stop, (err, items) => {
            if (err) return reject(err);
            resolve(items || []);
        });
    });
}

function ltrimAsync(client, key, start, stop) {
    return new Promise((resolve, reject) => {
        client.ltrim(key, start, stop, (err, result) => {
            if (err) return reject(err);
            resolve(result);
        });
    });
}

function llenAsync(client, key) {
    return new Promise((resolve, reject) => {
        client.llen(key, (err, result) => {
            if (err) return reject(err);
            resolve(Number(result) || 0);
        });
    });
}

function publishAsync(client, channel, message) {
    return new Promise((resolve, reject) => {
        client.publish(channel, message, (err, receivers) => {
            if (err) return reject(err);
            resolve(receivers);
        });
    });
}

function rpushAsync(client, key, value) {
    return new Promise((resolve, reject) => {
        client.rpush(key, value, (err, length) => {
            if (err) return reject(err);
            resolve(length);
        });
    });
}

function setLockAsync(client, key, value, ttlMs) {
    return new Promise((resolve, reject) => {
        client.set(key, value, "PX", ttlMs, "NX", (err, result) => {
            if (err) return reject(err);
            resolve(result);
        });
    });
}

const RELEASE_LOCK_SCRIPT = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

function releaseLockAsync(client, key, value) {
    return new Promise((resolve, reject) => {
        client.eval(RELEASE_LOCK_SCRIPT, 1, key, value, (err, result) => {
            if (err) return reject(err);
            resolve(result);
        });
    });
}

export function createSyncService({
    bufferClient,
    dotnetApiUrl = DOTNET_API_URL,
    chatSyncKey = CHAT_SYNC_KEY,
    appId = APPID,
    logger = console,
    httpPost = axios.post,
    lockKey = SYNC_LOCK_KEY,
    lockTtlMs = SYNC_LOCK_TTL_MS,
    lockToken = randomUUID(),
}) {
    let isSyncing = false;

    return async function syncToDotNet() {
        if (isSyncing) {
            logger.warn(`[${appId}] Sync skipped: previous sync still in progress`);
            return { skipped: true, reason: "in_progress" };
        }

        isSyncing = true;
        let lockAcquired = false;
        try {
            if (typeof bufferClient.set === "function") {
                try {
                    const lockResult = await setLockAsync(bufferClient, lockKey, lockToken, lockTtlMs);
                    if (lockResult !== "OK") {
                        logger.warn(`[${appId}] Sync skipped: distributed lock held`);
                        return { skipped: true, reason: "locked" };
                    }
                    lockAcquired = true;
                } catch (err) {
                    logger.error(`[${appId}] Sync lock acquire failed:`, err.message);
                    return { skipped: true, reason: "lock_error", error: err.message };
                }
            }

            const items = await lrangeAsync(bufferClient, "chat_buffer", 0, -1);
            if (items.length === 0) {
                return { skipped: true, reason: "empty" };
            }

            const messagesBatch = [];
            for (const item of items) {
                try {
                    const parsed = JSON.parse(item);
                    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                        messagesBatch.push(parsed);
                    } else {
                        logger.warn(`[${appId}] Skipping malformed buffered message: not an object`);
                    }
                } catch (err) {
                    logger.warn(`[${appId}] Skipping malformed buffered message:`, err.message);
                }
            }

            if (messagesBatch.length === 0) {
                logger.warn(`[${appId}] Dropping ${items.length} malformed buffered message(s)`);
                await ltrimAsync(bufferClient, "chat_buffer", items.length, -1);
                return { skipped: true, reason: "malformed" };
            }

            const headers = {};
            if (chatSyncKey) {
                headers["X-Chat-Sync-Key"] = chatSyncKey;
            }

            const response = await httpPost(dotnetApiUrl, messagesBatch, {
                headers,
                timeout: 10000,
                validateStatus: () => true,
            });

            if (response.status < 200 || response.status >= 300) {
                throw new Error(`Unexpected status ${response.status}`);
            }

            const currentLength = await llenAsync(bufferClient, "chat_buffer");
            if (currentLength < items.length) {
                logger.warn(`[${appId}] Buffer length changed during sync (${currentLength} < ${items.length}); skipping trim`);
                return { skipped: true, reason: "buffer_changed" };
            }

            await ltrimAsync(bufferClient, "chat_buffer", items.length, -1);
            logger.log(`[${appId}] Synced ${messagesBatch.length} message(s) to .NET`);
            return { synced: messagesBatch.length };
        } catch (err) {
            logger.error(`[${appId}] Sync failed:`, err.message);
            return { error: err.message };
        } finally {
            if (lockAcquired && typeof bufferClient.eval === "function") {
                try {
                    await releaseLockAsync(bufferClient, lockKey, lockToken);
                } catch (err) {
                    logger.error(`[${appId}] Sync lock release failed:`, err.message);
                }
            }
            isSyncing = false;
        }
    };
}

const activeSignalShutdowns = new Set();

export function startServer(overrides = {}) {
    const {
        subscriber: subscriberOverride,
        publisher: publisherOverride,
        bufferClient: bufferClientOverride,
        port = PORT,
        syncIntervalMs = SYNC_INTERVAL_MS,
        startSyncInterval = true,
        rateLimitMaxMessages = RATE_LIMIT_MAX_MESSAGES,
        rateLimitWindowMs = RATE_LIMIT_WINDOW_MS,
        handleSignals = false,
    } = overrides;
    const redisClients = subscriberOverride && publisherOverride && bufferClientOverride
        ? { subscriber: subscriberOverride, publisher: publisherOverride, bufferClient: bufferClientOverride }
        : createRedisClients();
    const { subscriber, publisher, bufferClient } = redisClients;
    const WebSocketServer = ws.server;
    const httpserver = http.createServer();
    const websocket = new WebSocketServer({
        httpServer: httpserver,
        autoAcceptConnections: false,
    });

    const rooms = new Map();
    let syncIntervalId = null;
    let shuttingDown = false;
    const syncToDotNet = createSyncService({ bufferClient });

    subscriber.on("message", (channel, message) => {
        try {
            const roomId = channel.split(":")[2];
            const roomConnections = rooms.get(roomId);
            if (!roomConnections) return;

            for (const con of roomConnections) {
                if (con.connected) {
                    con.sendUTF(message);
                }
            }
        } catch (err) {
            console.error(`[${APPID}] Redis message fanout error:`, err);
        }
    });

    websocket.on("request", (request) => {
        if (!isOriginAllowed(request.origin, ALLOWED_ORIGINS)) {
            request.reject(403, "Origin not allowed");
            return;
        }

        const con = request.accept(null, request.origin);
        let userRoomId = null;
        const rateLimiter = createRateLimiter({
            maxMessages: rateLimitMaxMessages,
            windowMs: rateLimitWindowMs,
        });

        con.on("message", async (message) => {
            try {
                const rate = rateLimiter.check();
                if (!rate.allowed) {
                    sendJson(con, { type: "error", error: "Rate limit exceeded" });
                    return;
                }
            if (message.type !== "utf8" || typeof message.utf8Data !== "string") {
                sendJson(con, { type: "error", error: "Only UTF-8 text messages are supported" });
                return;
            }

            const parsed = parseJsonMessage(message.utf8Data);
            if (!parsed.ok) {
                sendJson(con, { type: "error", error: parsed.error });
                return;
            }

            const data = parsed.data;
            if (typeof data.type !== "string") {
                sendJson(con, { type: "error", error: "Message type is required" });
                return;
            }

            if (data.type === "join") {
                const validated = validateJoinMessage(data, MESSAGE_LIMITS);
                if (!validated.ok) {
                    sendJson(con, { type: "error", error: validated.error });
                    return;
                }

                const nextRoomId = validated.roomId;
                if (userRoomId && userRoomId !== nextRoomId && rooms.has(userRoomId)) {
                    rooms.get(userRoomId).delete(con);
                    if (rooms.get(userRoomId).size === 0) {
                        subscriber.unsubscribe(`chat:room:${userRoomId}`);
                        rooms.delete(userRoomId);
                    }
                }

                userRoomId = nextRoomId;
                if (!rooms.has(userRoomId)) {
                    rooms.set(userRoomId, new Set());
                    subscriber.subscribe(`chat:room:${userRoomId}`);
                }
                rooms.get(userRoomId).add(con);
                console.log(`[${APPID}] User joined room ${userRoomId}`);
                sendJson(con, { type: "joined", roomId: userRoomId });
                return;
            }

            if (data.type === "chat") {
                if (!userRoomId) {
                    sendJson(con, { type: "error", error: "Join a room first" });
                    return;
                }

                const validated = validateChatMessage(data, MESSAGE_LIMITS);
                if (!validated.ok) {
                    sendJson(con, { type: "error", error: validated.error });
                    return;
                }

                if (validated.message.roomId !== userRoomId) {
                    sendJson(con, { type: "error", error: "roomId does not match joined room" });
                    return;
                }

                const timestamp = new Date().toISOString();
                const msgForRedis = createSyncPayload(validated.message, timestamp);
                const msgForClients = {
                    type: "chat",
                    senderId: validated.message.senderId,
                    senderName: validated.message.senderName,
                    roomId: validated.message.roomId,
                    content: validated.message.content,
                    timestamp,
                };

                const publishResult = await Promise.allSettled([
                    publishAsync(publisher, `chat:room:${userRoomId}`, JSON.stringify(msgForClients)),
                    rpushAsync(bufferClient, "chat_buffer", JSON.stringify(msgForRedis)),
                ]);
                const failures = [];
                if (publishResult[0].status === "rejected") {
                    console.error(`[${APPID}] Redis publish failed:`, publishResult[0].reason?.message || publishResult[0].reason);
                    failures.push("publish");
                }
                if (publishResult[1].status === "rejected") {
                    console.error(`[${APPID}] Redis rpush failed:`, publishResult[1].reason?.message || publishResult[1].reason);
                    failures.push("buffer");
                }
                if (failures.length > 0) {
                    sendJson(con, { type: "error", error: `Message delivery failed: ${failures.join(", ")}` });
                }
                return;
            }

            sendJson(con, { type: "error", error: "Unsupported message type" });
            } catch (err) {
                console.error(`[${APPID}] Message handler error:`, err);
                sendJson(con, { type: "error", error: "Internal server error" });
            }
        });

        con.on("close", () => {
            if (userRoomId && rooms.has(userRoomId)) {
                rooms.get(userRoomId).delete(con);
                console.log(`[${APPID}] User left room ${userRoomId}`);
                if (rooms.get(userRoomId).size === 0) {
                    subscriber.unsubscribe(`chat:room:${userRoomId}`);
                    rooms.delete(userRoomId);
                }
            }
        });
    });

    function closeRedisClient(client, name) {
        return new Promise((resolve) => {
            try {
                client.quit(() => {
                    console.log(`[${APPID}] Redis ${name} closed`);
                    resolve();
                });
            } catch (err) {
                console.error(`[${APPID}] Redis ${name} close error:`, err.message);
                resolve();
            }
        });
    }

    let sigTermHandler = null;
    let sigIntHandler = null;

    async function shutdown(signal) {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`[${APPID}] Received ${signal}, shutting down...`);

        if (sigTermHandler) process.off("SIGTERM", sigTermHandler);
        if (sigIntHandler) process.off("SIGINT", sigIntHandler);
        activeSignalShutdowns.delete(shutdown);

        if (syncIntervalId) {
            clearInterval(syncIntervalId);
            syncIntervalId = null;
        }

        await new Promise((resolve) => {
            httpserver.close(() => {
                console.log(`[${APPID}] HTTP server closed`);
                resolve();
            });
            setTimeout(resolve, 5000).unref?.();
        });

        await Promise.all([
            closeRedisClient(subscriber, "Sub"),
            closeRedisClient(publisher, "Pub"),
            closeRedisClient(bufferClient, "Buffer"),
        ]);

        process.exit(0);
    }

    if (handleSignals) {
        sigTermHandler = () => { void shutdown("SIGTERM"); };
        sigIntHandler = () => { void shutdown("SIGINT"); };
        process.on("SIGTERM", sigTermHandler);
        process.on("SIGINT", sigIntHandler);
        activeSignalShutdowns.add(shutdown);
    }

    httpserver.listen(port, () => {
        console.log(`[${APPID}] Server listening on port ${port}`);
        console.log(`[${APPID}] Redis target ${REDIS_HOST}:${REDIS_PORT}`);
        console.log(`[${APPID}] Sync target ${DOTNET_API_URL} every ${syncIntervalMs}ms`);
    });

    if (startSyncInterval) {
        syncIntervalId = setInterval(() => {
            void syncToDotNet();
        }, syncIntervalMs);
        if (typeof syncIntervalId.unref === "function") {
            syncIntervalId.unref();
        }
    }

    return { httpserver, websocket, rooms, syncToDotNet, shutdown, subscriber, publisher, bufferClient };
}

const isMainModule = process.argv[1] && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isMainModule) {
    startServer({ handleSignals: true });
}
