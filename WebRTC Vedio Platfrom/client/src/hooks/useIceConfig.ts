import { useEffect, useState } from 'react';
import type { IceConfigResponse } from '../types';

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

export function useIceConfig(): RTCIceServer[] {
  const [iceServers, setIceServers] = useState<RTCIceServer[]>(FALLBACK_ICE_SERVERS);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/ice-config')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: IceConfigResponse | null) => {
        if (cancelled || !data || !Array.isArray(data.iceServers) || data.iceServers.length === 0) return;
        setIceServers(data.iceServers);
      })
      .catch(() => {
        // Keep the STUN fallback when the endpoint is unavailable.
      });
    return () => { cancelled = true; };
  }, []);

  return iceServers;
}
