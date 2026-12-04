import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { SignalPayload } from '../types';

export interface SignalingHandlers {
  onConnect: () => void;
  onDisconnect: () => void;
  onPeerJoined: () => void;
  onPeerLeft: () => void;
  onSignal: (payload: SignalPayload) => void;
  onError: (message: string) => void;
  onServerMessage: (message: string) => void;
}

export interface SignalingController {
  connected: boolean;
  error: string | null;
  connect: (token: string | null) => void;
  disconnect: () => void;
  emitSignal: (payload: SignalPayload) => void;
  emitMessage: (text: string) => void;
  clearError: () => void;
}

export function useSignaling(roomId: string, handlers: SignalingHandlers): SignalingController {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const socket = io(`/${roomId}`, {
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: 8,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
      transports: ['websocket', 'polling']
    });
    socketRef.current = socket;

    const onConnect = () => {
      setConnected(true);
      setError(null);
      handlersRef.current.onConnect();
    };
    const onDisconnect = (reason: string) => {
      setConnected(false);
      handlersRef.current.onDisconnect();
      if (reason === 'io server disconnect') setError('The signaling server closed the connection.');
    };
    const onPeerJoined = () => handlersRef.current.onPeerJoined();
    const onPeerLeft = () => handlersRef.current.onPeerLeft();
    const onSignal = (payload: SignalPayload) => handlersRef.current.onSignal(payload);
    const onServerMessage = (message: string) => handlersRef.current.onServerMessage(String(message));
    const onConnectError = (cause: Error) => {
      const message = cause && cause.message ? cause.message : 'Unable to connect to signaling server.';
      setConnected(false);
      setError(message);
      // Fatal errors should not be retried endlessly (e.g. room full, unauthorized)
      if (/full|max 2 participants|unauthorized/i.test(message)) {
        socket.disconnect();
      }
      handlersRef.current.onError(message);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connected peer', onPeerJoined);
    socket.on('disconnected peer', onPeerLeft);
    socket.on('signal', onSignal);
    socket.on('chat-message', onServerMessage);
    socket.on('connect_error', onConnectError);

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [roomId]);

  const connect = useCallback((token: string | null) => {
    const socket = socketRef.current;
    if (!socket) return;
    socket.auth = token ? { token } : {};
    setError(null);
    if (!socket.connected) socket.connect();
  }, []);

  const disconnect = useCallback(() => {
    setConnected(false);
    socketRef.current?.disconnect();
  }, []);

  const emitSignal = useCallback((payload: SignalPayload) => {
    socketRef.current?.emit('signal', payload);
  }, []);

  const emitMessage = useCallback((text: string) => {
    socketRef.current?.emit('chat-message', text);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { connected, error, connect, disconnect, emitSignal, emitMessage, clearError };
}
