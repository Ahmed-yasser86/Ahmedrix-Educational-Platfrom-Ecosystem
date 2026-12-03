const ROOM_PATTERN = /^\d{7}$/;

export function createRoomId(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const values = new Uint32Array(1);
    crypto.getRandomValues(values);
    return String(values[0] % 10_000_000).padStart(7, '0');
  }
  return String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0');
}

export interface RoomFromHash {
  roomId: string;
  token: string | null;
}

// Hash forms: #1234567 or #1234567:<expires>:<signature> (signed invite link).
export function parseRoomHash(hash: string): RoomFromHash {
  const raw = String(hash || '').replace(/^#/, '');
  const parts = raw.split(':');
  if (ROOM_PATTERN.test(parts[0] || '')) {
    return { roomId: parts[0], token: parts.length === 3 ? raw : null };
  }
  return { roomId: createRoomId(), token: null };
}

export function buildInviteUrl(roomId: string, token: string | null): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#${roomId}${token ? `:${token}` : ''}`;
}

export function readApiBaseUrl(): string {
  const configured = window.APP_CONFIG?.apiBaseUrl
    || document.documentElement.getAttribute('data-api-base-url')
    || '';
  return String(configured).trim().replace(/\/$/, '');
}

// Legacy deployments can inject a WEBRTC_SIGNALING_SECRET value into the page
// (via config, data attribute or query string) and keep authenticating.
export function readProvidedToken(): string | null {
  const fromConfig = window.APP_CONFIG?.signalToken;
  const fromAttribute = document.documentElement.getAttribute('data-signal-token');
  const fromQuery = new URLSearchParams(window.location.search).get('token');
  return fromConfig || fromAttribute || fromQuery || null;
}

export function createMessageId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
