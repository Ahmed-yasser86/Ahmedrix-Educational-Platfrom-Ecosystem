export interface SignalPayload {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit | null;
}

export interface FeatureState {
  audio?: boolean;
  video?: boolean;
  binaryDataType?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'self' | 'peer';
  text: string;
  timeStamp: number;
  imageUrl?: string;
  imageName?: string;
  received?: boolean;
  delayed?: boolean;
}

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'waiting'
  | 'peer-joined'
  | 'connected'
  | 'disconnected'
  | 'error';

export interface Feedback {
  message: string;
  type: '' | 'error' | 'success';
}

export interface JoinTokenResponse {
  roomId: string;
  token: string | null;
  expiresAt: number | null;
}

export interface IceConfigResponse {
  iceServers: RTCIceServer[];
}

declare global {
  interface Window {
    APP_CONFIG?: { apiBaseUrl?: string; signalToken?: string };
  }
}
