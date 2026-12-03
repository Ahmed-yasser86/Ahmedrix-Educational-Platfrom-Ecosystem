import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useIceConfig } from './useIceConfig';
import { useMedia } from './useMedia';
import { useSignaling, type SignalingHandlers } from './useSignaling';
import { buildInviteUrl, createMessageId, parseRoomHash, readApiBaseUrl, readProvidedToken } from '../lib/room';
import { filterClass, nextFilter, type VideoFilter } from '../lib/videoFx';
import type {
  ChatMessage,
  ConnectionStatus,
  FeatureState,
  Feedback,
  JoinTokenResponse,
  SignalPayload
} from '../types';

interface FileMetadata {
  kind: string;
  name: string;
  size: number;
  timestamp: number;
  type: string;
  text: string;
}

interface FilePayload {
  metadata: FileMetadata;
  file: File;
}

type QueuedPayload =
  | { kind: 'chat'; payload: Record<string, unknown> }
  | { kind: 'file'; payload: FilePayload };

export interface WebRoomController {
  roomId: string;
  inviteUrl: string;
  joined: boolean;
  status: ConnectionStatus;
  feedback: Feedback;
  messages: ChatMessage[];
  selfStream: MediaStream | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  mediaError: string | null;
  peerFeatures: FeatureState;
  peerMuted: boolean;
  selfFilter: VideoFilter | null;
  peerFilter: VideoFilter | null;
  copied: boolean;
  selfVideoRef: React.RefObject<HTMLVideoElement>;
  peerVideoRef: React.RefObject<HTMLVideoElement>;
  selfFilterClass: string;
  peerFilterClass: string;
  join: () => Promise<void>;
  leave: () => void;
  reconnect: () => void;
  toggleMic: () => void;
  toggleCam: () => void;
  cycleFilter: () => void;
  sendMessage: (text: string) => boolean;
  sendImage: (file: File) => void;
  copyInvite: () => void;
}

const noop = () => undefined;

function statusFromConnection(state: RTCPeerConnectionState): ConnectionStatus | null {
  if (state === 'connected') return 'connected';
  if (state === 'connecting' || state === 'new') return 'connecting';
  if (state === 'disconnected' || state === 'failed' || state === 'closed') return 'waiting';
  return null;
}

export function useWebRoom(): WebRoomController {
  const initialRoom = useMemo(() => parseRoomHash(window.location.hash), []);
  const [roomId] = useState(initialRoom.roomId);
  const [token, setToken] = useState<string | null>(initialRoom.token);
  const [joined, setJoined] = useState(false);
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [feedback, setFeedback] = useState<Feedback>({ message: '', type: '' });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [peerFeatures, setPeerFeatures] = useState<FeatureState>({});
  const [selfFilter, setSelfFilter] = useState<VideoFilter | null>(null);
  const [peerFilter, setPeerFilter] = useState<VideoFilter | null>(null);
  const [copied, setCopied] = useState(false);

  const iceServers = useIceConfig();
  const iceRef = useRef(iceServers);
  iceRef.current = iceServers;

  const {
    stream: mediaStream,
    audioEnabled,
    videoEnabled,
    error: mediaError,
    request: requestMedia,
    toggleMic: toggleTrackMic,
    toggleCam: toggleTrackCam,
    stop: stopMedia
  } = useMedia();

  const mediaStreamRef = useRef(mediaStream);
  mediaStreamRef.current = mediaStream;
  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const videoEnabledRef = useRef(videoEnabled);
  videoEnabledRef.current = videoEnabled;
  const joinedRef = useRef(joined);
  joinedRef.current = joined;
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const selfVideoRef = useRef<HTMLVideoElement>(null);
  const peerVideoRef = useRef<HTMLVideoElement>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const peerStreamRef = useRef<MediaStream>(new MediaStream());
  const peerTracksRef = useRef<Record<string, MediaStreamTrack>>({});
  const chatChannelRef = useRef<RTCDataChannel | null>(null);
  const featuresChannelRef = useRef<RTCDataChannel | null>(null);
  const messageQueueRef = useRef<QueuedPayload[]>([]);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const imageUrlsRef = useRef<string[]>([]);
  const filterIndexRef = useRef(-1);
  const negotiationRef = useRef({
    isPolite: false,
    isMakingOffer: false,
    isIgnoringOffer: false,
    isSettingRemoteAnswerPending: false
  });

  const callbacksRef = useRef<SignalingHandlers>({
    onConnect: noop,
    onDisconnect: noop,
    onPeerJoined: noop,
    onPeerLeft: noop,
    onSignal: noop,
    onError: noop,
    onServerMessage: noop
  });

  const signaling = useSignaling(roomId, {
    onConnect: () => callbacksRef.current.onConnect(),
    onDisconnect: () => callbacksRef.current.onDisconnect(),
    onPeerJoined: () => callbacksRef.current.onPeerJoined(),
    onPeerLeft: () => callbacksRef.current.onPeerLeft(),
    onSignal: (payload) => callbacksRef.current.onSignal(payload),
    onError: (message) => callbacksRef.current.onError(message),
    onServerMessage: (message) => callbacksRef.current.onServerMessage(message)
  });

  const setStatusFeedback = useCallback((message: string, type: Feedback['type'] = '') => {
    setFeedback({ message, type });
  }, []);

  const appendMessage = useCallback((message: ChatMessage) => {
    setMessages((previous) => [...previous, message]);
  }, []);

  const handleResponse = useCallback((response: { id?: unknown; timeStamp?: unknown }) => {
    if (response.id === undefined || response.id === null) return;
    const id = String(response.id);
    const stamp = Number(response.timeStamp);
    setMessages((previous) => previous.map((message) => (
      message.id === id
        ? { ...message, received: true, delayed: Number.isFinite(stamp) && stamp - Number(id) > 1000 }
        : message
    )));
  }, []);

  const shareFeatures = useCallback((features: FeatureState) => {
    const channel = featuresChannelRef.current;
    if (!channel || channel.readyState !== 'open') return;
    try { channel.send(JSON.stringify(features)); } catch (cause) { console.warn('Could not send feature:', cause); }
  }, []);

  const applyPeerVideoFeature = useCallback((enabled: boolean) => {
    const track = peerTracksRef.current.video;
    if (!track) return;
    const stream = peerStreamRef.current;
    const tracks = stream.getTracks().filter((candidate) => candidate !== track);
    if (enabled) tracks.unshift(track);
    const next = new MediaStream(tracks);
    peerStreamRef.current = next;
    if (peerVideoRef.current) peerVideoRef.current.srcObject = next;
  }, []);

  const attachFeatureChannel = useCallback((channel: RTCDataChannel) => {
    featuresChannelRef.current = channel;
    channel.binaryType = 'arraybuffer';
    channel.onmessage = (event) => {
      try {
        const features = JSON.parse(String(event.data)) as FeatureState;
        setPeerFeatures((previous) => ({ ...previous, ...features }));
        if (typeof features.video === 'boolean') applyPeerVideoFeature(features.video);
      } catch (cause) {
        console.warn('Invalid features message:', cause);
      }
    };
    channel.onopen = () => {
      shareFeatures({ audio: audioEnabledRef.current, video: videoEnabledRef.current });
    };
  }, [applyPeerVideoFeature, shareFeatures]);

  const createFileChannel = useCallback(({ metadata, file }: FilePayload) => {
    const connection = peerConnectionRef.current;
    if (!connection || connection.connectionState === 'closed') {
      messageQueueRef.current.unshift({ kind: 'file', payload: { metadata, file } });
      return;
    }
    const channel = connection.createDataChannel(`${metadata.kind}-${metadata.name}`);
    channel.binaryType = 'arraybuffer';
    channel.onopen = async () => {
      try {
        const data = await file.arrayBuffer();
        channel.send(JSON.stringify(metadata));
        const chunkSize = 16 * 1024;
        for (let offset = 0; offset < metadata.size; offset += chunkSize) {
          channel.send(data.slice(offset, Math.min(offset + chunkSize, metadata.size)));
        }
      } catch (cause) {
        console.error('Could not send image:', cause);
      }
    };
    channel.onmessage = (event) => {
      try { handleResponse(JSON.parse(String(event.data))); } catch { /* ignore malformed ack */ }
      try { channel.close(); } catch { /* already closed */ }
    };
  }, [handleResponse]);

  const sendQueuedPayload = useCallback((item: QueuedPayload, channel?: RTCDataChannel | null) => {
    if (item.kind === 'file') {
      createFileChannel(item.payload);
      return;
    }
    const target = channel || chatChannelRef.current;
    if (!target || target.readyState !== 'open') {
      messageQueueRef.current.push(item);
      return;
    }
    try {
      target.send(JSON.stringify(item.payload));
    } catch (cause) {
      console.error('Error sending message:', cause);
      messageQueueRef.current.push(item);
    }
  }, [createFileChannel]);

  const flushMessageQueue = useCallback(() => {
    const channel = chatChannelRef.current;
    if (!channel || channel.readyState !== 'open') return;
    while (messageQueueRef.current.length > 0) {
      const item = messageQueueRef.current[0];
      if (item.kind === 'file') {
        messageQueueRef.current.shift();
        sendQueuedPayload(item);
        continue;
      }
      if (channel.readyState !== 'open') break;
      messageQueueRef.current.shift();
      sendQueuedPayload(item, channel);
    }
  }, [sendQueuedPayload]);

  const attachChatChannel = useCallback((channel: RTCDataChannel) => {
    chatChannelRef.current = channel;
    channel.binaryType = 'arraybuffer';
    channel.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as {
          id?: string | number;
          text?: string;
          timeStamp?: number;
        };
        if (!message.id) {
          const timeStamp = Date.now();
          const replyId = message.timeStamp || timeStamp;
          appendMessage({
            id: String(replyId),
            sender: 'peer',
            text: String(message.text || ''),
            timeStamp: message.timeStamp || timeStamp
          });
          sendQueuedPayload({ kind: 'chat', payload: { id: replyId, timeStamp } }, channel);
        } else {
          handleResponse({ id: message.id, timeStamp: message.timeStamp });
        }
      } catch (cause) {
        console.warn('Invalid chat message:', cause);
      }
    };
    channel.onopen = () => flushMessageQueue();
  }, [appendMessage, flushMessageQueue, handleResponse, sendQueuedPayload]);

  const receiveFile = useCallback((channel: RTCDataChannel) => {
    channel.binaryType = 'arraybuffer';
    let chunks: ArrayBuffer[] = [];
    let metadata: FileMetadata | null = null;
    let bytesReceived = 0;

    channel.onmessage = (event) => {
      const data: unknown = event.data;
      if (typeof data === 'string' && data.trim().startsWith('{')) {
        try { metadata = JSON.parse(data) as FileMetadata; } catch { metadata = null; }
        return;
      }
      if (!metadata) return;
      const buffer = data instanceof ArrayBuffer
        ? data
        : ArrayBuffer.isView(data)
          ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
          : null;
      if (!buffer) return;
      bytesReceived += buffer.byteLength;
      chunks.push(buffer);
      if (bytesReceived >= metadata.size) {
        const receivedId = metadata.timestamp;
        const blob = new Blob(chunks, { type: metadata.type });
        const url = URL.createObjectURL(blob);
        imageUrlsRef.current.push(url);
        appendMessage({
          id: String(receivedId),
          sender: 'peer',
          text: metadata.text || `Image: ${metadata.name || 'image'}`,
          timeStamp: receivedId,
          imageUrl: url,
          imageName: metadata.name
        });
        chunks = [];
        bytesReceived = 0;
        metadata = null;
        try { channel.send(JSON.stringify({ id: receivedId, timeStamp: Date.now() })); } catch { /* ignore */ }
      }
    };
  }, [appendMessage]);

  const handleIncomingChannel = useCallback((channel: RTCDataChannel) => {
    if (channel.label.startsWith('filter-')) {
      setPeerFilter(channel.label.slice('filter-'.length) as VideoFilter);
      channel.onopen = () => { try { channel.close(); } catch { /* already closed */ } };
    } else if (channel.label.startsWith('image-')) {
      receiveFile(channel);
    }
  }, [receiveFile]);

  const ensurePeerConnection = useCallback(() => {
    const existing = peerConnectionRef.current;
    if (existing && existing.connectionState !== 'closed') return existing;

    const connection = new RTCPeerConnection({ iceServers: iceRef.current });
    peerConnectionRef.current = connection;

    connection.onnegotiationneeded = async () => {
      try {
        negotiationRef.current.isMakingOffer = true;
        const offer = await connection.createOffer();
        await connection.setLocalDescription(offer);
        if (connection.localDescription) signaling.emitSignal({ description: connection.localDescription });
      } catch (cause) {
        console.error('Negotiation error:', cause);
      } finally {
        negotiationRef.current.isMakingOffer = false;
      }
    };

    connection.onicecandidate = ({ candidate }) => {
      signaling.emitSignal({ candidate: candidate ? candidate.toJSON() : null });
    };

    connection.ontrack = ({ track }) => {
      peerTracksRef.current[track.kind] = track;
      const stream = peerStreamRef.current;
      if (!stream.getTracks().includes(track)) stream.addTrack(track);
      if (peerVideoRef.current) peerVideoRef.current.srcObject = stream;
      setPeerFeatures((previous) => ({ ...previous, [track.kind]: track.enabled }));
    };

    connection.onconnectionstatechange = () => {
      const next = statusFromConnection(connection.connectionState);
      if (next) setStatus(next);
      if (connection.connectionState === 'connected') setStatusFeedback('Connected. You can chat and share images.', 'success');
      if (connection.connectionState === 'failed') setStatusFeedback('Peer connection failed. Check your network or TURN settings.', 'error');
    };

    connection.ondatachannel = ({ channel }) => handleIncomingChannel(channel);

    const stream = mediaStreamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try { connection.addTrack(track, stream); } catch (cause) { console.warn('addTrack failed:', cause); }
      }
    }

    attachChatChannel(connection.createDataChannel('chat', { negotiated: true, id: 100 }));
    attachFeatureChannel(connection.createDataChannel('features', { negotiated: true, id: 110 }));
    return connection;
  }, [attachChatChannel, attachFeatureChannel, handleIncomingChannel, setStatusFeedback, signaling]);

  const resetPeer = useCallback(() => {
    const connection = peerConnectionRef.current;
    peerConnectionRef.current = null;
    if (connection) {
      connection.onnegotiationneeded = null;
      connection.onicecandidate = null;
      connection.ontrack = null;
      connection.onconnectionstatechange = null;
      connection.ondatachannel = null;
      try { connection.close(); } catch (cause) { console.warn('Error closing peer connection:', cause); }
    }
    peerStreamRef.current = new MediaStream();
    peerTracksRef.current = {};
    chatChannelRef.current = null;
    featuresChannelRef.current = null;
    messageQueueRef.current = [];
    pendingCandidatesRef.current = [];
    negotiationRef.current = {
      isPolite: false,
      isMakingOffer: false,
      isIgnoringOffer: false,
      isSettingRemoteAnswerPending: false
    };
    if (peerVideoRef.current) peerVideoRef.current.srcObject = null;
    setPeerFeatures({});
    setPeerFilter(null);
    setSelfFilter(null);
    filterIndexRef.current = -1;
  }, []);

  const handleSignal = useCallback(async ({ description, candidate }: SignalPayload) => {
    const connection = ensurePeerConnection();
    if (description) {
      const { isMakingOffer, isSettingRemoteAnswerPending } = negotiationRef.current;
      const readyForOffer = !isMakingOffer
        && (connection.signalingState === 'stable' || isSettingRemoteAnswerPending);
      const isOfferCollision = description.type === 'offer' && !readyForOffer;
      negotiationRef.current.isIgnoringOffer = !negotiationRef.current.isPolite && isOfferCollision;
      if (negotiationRef.current.isIgnoringOffer) return;

      negotiationRef.current.isSettingRemoteAnswerPending = description.type === 'answer';
      try {
        await connection.setRemoteDescription(description);
        const pending = pendingCandidatesRef.current.splice(0);
        for (const queued of pending) {
          try { await connection.addIceCandidate(queued); } catch (cause) { console.warn("Queued ICE candidate rejected:", cause); }
        }
      } finally {
        negotiationRef.current.isSettingRemoteAnswerPending = false;
      }

      if (description.type === 'offer') {
        const answer = await connection.createAnswer();
        await connection.setLocalDescription(answer);
        if (connection.localDescription) signaling.emitSignal({ description: connection.localDescription });
      }
    } else if (candidate) {
      if (!connection.remoteDescription) {
        pendingCandidatesRef.current.push(candidate);
        return;
      }
      try {
        await connection.addIceCandidate(candidate);
      } catch (cause) {
        if (!negotiationRef.current.isIgnoringOffer) console.error('Could not add remote ICE candidate:', cause);
      }
    }
  }, [ensurePeerConnection, signaling]);

  const handlePeerJoined = useCallback(() => {
    negotiationRef.current.isPolite = true;
    setStatusFeedback('Remote participant joined. Establishing connection...');
    setStatus('peer-joined');
    ensurePeerConnection();
  }, [ensurePeerConnection, setStatusFeedback]);

  const handlePeerLeft = useCallback(() => {
    resetPeer();
    if (joinedRef.current && signaling.connected) ensurePeerConnection();
    setStatusFeedback('Remote participant left the room.');
    setStatus('waiting');
  }, [ensurePeerConnection, resetPeer, setStatusFeedback, signaling.connected]);

  const handleConnect = useCallback(() => {
    if (!joinedRef.current) return;
    setStatus('waiting');
    setStatusFeedback('Connected to signaling. Waiting for another participant.');
    ensurePeerConnection();
  }, [ensurePeerConnection, setStatusFeedback]);

  const handleDisconnect = useCallback(() => {
    if (!joinedRef.current) return;
    resetPeer();
    setStatus('disconnected');
    setStatusFeedback('Connection lost. Reconnecting...', 'error');
  }, [resetPeer, setStatusFeedback]);

  const handleSignalingError = useCallback((message: string) => {
    joinedRef.current = false;
    setJoined(false);
    resetPeer();
    setStatus('error');
    setStatusFeedback(message || 'Unable to connect to signaling server.', 'error');
  }, [resetPeer, setStatusFeedback]);

  const handleServerMessage = useCallback((message: string) => {
    if (!message) return;
    const now = Date.now();
    setMessages((previous) => {
      const duplicate = previous.some((item) => item.sender === 'peer' && item.text === message && Math.abs(now - Number(item.timeStamp)) < 3000);
      if (duplicate) return previous;
      return [...previous, {
        id: `signal-${now}-${Math.random().toString(36).slice(2, 8)}`,
        sender: 'peer',
        text: message,
        timeStamp: now
      }];
    });
    setFeedback((previous) => previous.message ? previous : { message, type: '' });
  }, []);

  callbacksRef.current = {
    onConnect: handleConnect,
    onDisconnect: handleDisconnect,
    onPeerJoined: handlePeerJoined,
    onPeerLeft: handlePeerLeft,
    onSignal: (payload) => { void handleSignal(payload); },
    onError: handleSignalingError,
    onServerMessage: handleServerMessage
  };

  const reportRoom = useCallback(() => {
    if (!window.location.hash || window.location.hash === '#') return;
    const config = (window.APP_CONFIG || {}) as Record<string, unknown>;
    const hasIdentityCookie = document.cookie.includes('.AspNetCore.Identity.Application');
    const hasReportingToken = Boolean(config.roomReportingToken || config.signalToken);
    if (!hasIdentityCookie && !hasReportingToken) return;
    const apiBase = readApiBaseUrl();
    fetch(`${apiBase}/api/VideoCallConnectionLayer/save-room`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomUrl: window.location.href })
    })
      .then(async (response) => {
        let data: { message?: string } | null = null;
        try { data = await response.json(); } catch { data = null; }
        if (response.ok) {
          console.log('Room save success:', data?.message || 'Room link saved.');
        } else {
          console.warn('Room save failed:', response.status);
        }
      })
      .catch((cause) => console.warn('Room save network error:', cause));
  }, []);

  const join = useCallback(async () => {
    if (joinedRef.current) return;
    joinedRef.current = true;
    setJoined(true);
    setStatus('connecting');
    setStatusFeedback('Joining room...');

    await requestMedia();

    let authToken = tokenRef.current || readProvidedToken();
    if (authToken) {
      tokenRef.current = authToken;
      setToken(authToken);
    }
    if (!authToken) {
      try {
        const response = await fetch(`/api/join-token?roomId=${encodeURIComponent(roomId)}`);
        if (response.ok) {
          const data = (await response.json()) as JoinTokenResponse;
          if (data.token) {
            authToken = data.token;
            tokenRef.current = data.token;
            setToken(data.token);
          }
        }
      } catch (cause) {
        console.warn('Could not obtain join token:', cause);
      }
    }

    ensurePeerConnection();
    signaling.connect(authToken);
    reportRoom();
  }, [ensurePeerConnection, reportRoom, requestMedia, roomId, setStatusFeedback, signaling]);

  const leave = useCallback(() => {
    joinedRef.current = false;
    setJoined(false);
    signaling.disconnect();
    resetPeer();
    setStatus('disconnected');
    setStatusFeedback('You left the call.');
    stopMedia();
  }, [resetPeer, setStatusFeedback, signaling, stopMedia]);

  const reconnect = useCallback(() => {
    joinedRef.current = true;
    setJoined(true);
    resetPeer();
    setStatus('connecting');
    setStatusFeedback('Reconnecting...');
    signaling.connect(tokenRef.current);
  }, [resetPeer, setStatusFeedback, signaling]);

  const toggleMic = useCallback(() => {
    const enabled = toggleTrackMic();
    shareFeatures({ audio: enabled });
  }, [shareFeatures, toggleTrackMic]);

  const toggleCam = useCallback(() => {
    const enabled = toggleTrackCam();
    shareFeatures({ video: enabled });
  }, [shareFeatures, toggleTrackCam]);

  const cycleFilter = useCallback(() => {
    const connection = peerConnectionRef.current;
    if (!connection || connection.connectionState !== 'connected') {
      setStatusFeedback('Connect with a peer before changing the video filter.', 'error');
      return;
    }
    const { name, index } = nextFilter(filterIndexRef.current);
    filterIndexRef.current = index;
    setSelfFilter(name);
    const label = `filter-${name}`;
    const channel = connection.createDataChannel(label);
    channel.onclose = () => console.log(`Filter data channel closed: ${label}`);
  }, [setStatusFeedback]);

  const sendMessage = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return false;
    const message: ChatMessage = {
      id: createMessageId(),
      sender: 'self',
      text: trimmed,
      timeStamp: Date.now()
    };
    appendMessage(message);
    sendQueuedPayload({
      kind: 'chat',
      payload: { id: message.id, text: message.text, timeStamp: message.timeStamp }
    });
    signaling.emitMessage(trimmed);
    return true;
  }, [appendMessage, sendQueuedPayload, signaling]);

  const sendImage = useCallback((file: File) => {
    const metadata: FileMetadata = {
      kind: 'image',
      name: file.name,
      size: file.size,
      timestamp: Date.now(),
      type: file.type || 'application/octet-stream',
      text: `Image: ${file.name}`
    };
    const url = URL.createObjectURL(file);
    imageUrlsRef.current.push(url);
    appendMessage({
      id: String(metadata.timestamp),
      sender: 'self',
      text: metadata.text,
      timeStamp: metadata.timestamp,
      imageUrl: url,
      imageName: file.name
    });
    sendQueuedPayload({ kind: 'file', payload: { metadata, file } });
  }, [appendMessage, sendQueuedPayload]);

  const copyInvite = useCallback(() => {
    const url = buildInviteUrl(roomId, tokenRef.current);
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setStatusFeedback('Invite link copied to clipboard.', 'success');
    }).catch(() => {
      setStatusFeedback('Could not copy the invite link. Copy it from the address bar instead.', 'error');
    });
  }, [roomId, setStatusFeedback]);

  const inviteUrl = useMemo(() => buildInviteUrl(roomId, token), [roomId, token]);

  useEffect(() => {
    document.title = `Room ${roomId} - WebRTC Video Room`;
    if (!/^#\d{7}(:|$)/.test(window.location.hash)) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${roomId}`);
    }
  }, [roomId]);

  useEffect(() => {
    if (selfVideoRef.current) selfVideoRef.current.srcObject = mediaStream;
  }, [mediaStream]);

  useEffect(() => {
    const connection = peerConnectionRef.current;
    if (!connection || !mediaStream) return;
    for (const track of mediaStream.getTracks()) {
      if (!connection.getSenders().some((sender) => sender.track === track)) {
        try { connection.addTrack(track, mediaStream); } catch { /* ignore */ }
      }
    }
  }, [mediaStream]);

  useEffect(() => {
    document.body.className = status;
  }, [status]);

  useEffect(() => () => {
    const connection = peerConnectionRef.current;
    if (connection) {
      try { connection.close(); } catch { /* ignore */ }
      peerConnectionRef.current = null;
    }
    for (const url of imageUrlsRef.current) URL.revokeObjectURL(url);
  }, []);

  return {
    roomId,
    inviteUrl,
    joined,
    status,
    feedback,
    messages,
    selfStream: mediaStream,
    audioEnabled,
    videoEnabled,
    mediaError,
    peerFeatures,
    peerMuted: peerFeatures.audio === false,
    selfFilter,
    peerFilter,
    copied,
    selfVideoRef,
    peerVideoRef,
    selfFilterClass: filterClass(selfFilter),
    peerFilterClass: filterClass(peerFilter),
    join,
    leave,
    reconnect,
    toggleMic,
    toggleCam,
    cycleFilter,
    sendMessage,
    sendImage,
    copyInvite
  };
}

