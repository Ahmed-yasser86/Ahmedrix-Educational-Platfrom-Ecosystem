import { createHash, randomUUID } from "node:crypto";

export const DEFAULT_MAX_CONTENT_LENGTH = 2000;
export const DEFAULT_MAX_SENDER_NAME_LENGTH = 100;
export const DEFAULT_MAX_SENDER_ID_LENGTH = 100;
export const DEFAULT_MAX_ROOM_ID_LENGTH = 100;
export const DEFAULT_RATE_LIMIT_MAX_MESSAGES = 30;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 10000;

export function parseJsonMessage(raw) {
    if (typeof raw !== "string") {
        return { ok: false, error: "Message must be a UTF-8 string" };
    }
    try {
        const data = JSON.parse(raw);
        if (!data || typeof data !== "object" || Array.isArray(data)) {
            return { ok: false, error: "Message must be a JSON object" };
        }
        return { ok: true, data };
    } catch {
        return { ok: false, error: "Invalid JSON" };
    }
}

export function normalizeRoomId(roomId) {
    if (typeof roomId === "number" && Number.isInteger(roomId)) {
        return String(roomId);
    }
    if (typeof roomId === "string") {
        const trimmed = roomId.trim();
        return trimmed.length > 0 ? trimmed : null;
    }
    return null;
}

export function toSyncRoomId(roomId) {
    const normalized = normalizeRoomId(roomId);
    if (normalized === null) return null;
    // Keep sync contract explicit as string to avoid numeric/string DTO mismatch on .NET side.
    return normalized;
}

export function validateJoinMessage(data, limits = {}) {
    const maxRoomIdLength = limits.maxRoomIdLength ?? DEFAULT_MAX_ROOM_ID_LENGTH;
    const roomId = normalizeRoomId(data.roomId);
    if (roomId === null) {
        return { ok: false, error: "roomId is required" };
    }
    if (roomId.length > maxRoomIdLength) {
        return { ok: false, error: "roomId is too long" };
    }
    return { ok: true, roomId };
}

export function validateChatMessage(data, limits = {}) {
    const maxContentLength = limits.maxContentLength ?? DEFAULT_MAX_CONTENT_LENGTH;
    const maxSenderNameLength = limits.maxSenderNameLength ?? DEFAULT_MAX_SENDER_NAME_LENGTH;
    const maxSenderIdLength = limits.maxSenderIdLength ?? DEFAULT_MAX_SENDER_ID_LENGTH;
    const maxRoomIdLength = limits.maxRoomIdLength ?? DEFAULT_MAX_ROOM_ID_LENGTH;

    const roomId = normalizeRoomId(data.roomId);
    if (roomId === null) {
        return { ok: false, error: "roomId is required" };
    }
    if (roomId.length > maxRoomIdLength) {
        return { ok: false, error: "roomId is too long" };
    }

    if (typeof data.senderId !== "string" || data.senderId.trim().length === 0) {
        return { ok: false, error: "senderId is required" };
    }
    if (data.senderId.length > maxSenderIdLength) {
        return { ok: false, error: "senderId is too long" };
    }

    if (typeof data.senderName !== "string" || data.senderName.trim().length === 0) {
        return { ok: false, error: "senderName is required" };
    }
    if (data.senderName.length > maxSenderNameLength) {
        return { ok: false, error: "senderName is too long" };
    }

    if (typeof data.content !== "string" || data.content.trim().length === 0) {
        return { ok: false, error: "content is required" };
    }
    if (data.content.length > maxContentLength) {
        return { ok: false, error: "content is too long" };
    }

    return {
        ok: true,
        message: {
            senderId: data.senderId.trim(),
            senderName: data.senderName.trim(),
            roomId,
            content: data.content,
        },
    };
}

export function createMessageId(message, timestamp) {
    if (typeof randomUUID === "function") {
        return randomUUID();
    }
    const seed = `${message.senderId}|${normalizeRoomId(message.roomId)}|${timestamp}|${message.content}`;
    return createHash("sha256").update(seed).digest("hex");
}

export function createSyncPayload(message, timestamp = new Date().toISOString()) {
    return {
        id: createMessageId(message, timestamp),
        senderId: message.senderId,
        roomId: toSyncRoomId(message.roomId),
        content: message.content,
        timestamp,
    };
}

export function isOriginAllowed(origin, allowedOrigins) {
    if (!allowedOrigins || allowedOrigins.length === 0 || allowedOrigins.includes("*")) {
        return true;
    }
    if (!origin) return false;
    return allowedOrigins.includes(origin);
}

export function createRateLimiter({ maxMessages = DEFAULT_RATE_LIMIT_MAX_MESSAGES, windowMs = DEFAULT_RATE_LIMIT_WINDOW_MS } = {}) {
    const limit = Math.max(1, Number(maxMessages) || DEFAULT_RATE_LIMIT_MAX_MESSAGES);
    const windowSizeMs = Math.max(1, Number(windowMs) || DEFAULT_RATE_LIMIT_WINDOW_MS);
    let windowStart = -1;
    let count = 0;

    return {
        check(now = Date.now()) {
            if (windowStart < 0 || now - windowStart >= windowSizeMs) {
                windowStart = now;
                count = 0;
            }
            count += 1;
            if (count > limit) {
                const retryAfterMs = Math.max(0, windowSizeMs - (now - windowStart));
                return { allowed: false, retryAfterMs, limit, windowMs: windowSizeMs };
            }
            return { allowed: true, remaining: limit - count, limit, windowMs: windowSizeMs };
        },
    };
}
