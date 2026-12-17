type Signal = unknown;

export interface ICallData {
  callerId: number;
  callerNickname?: string;
  fileCount?: number;
  totalBytes?: number;
  signal: Signal;
}

export interface ICallInitData {
  peerId: number;
  callerNickname?: string;
  fileCount?: number;
  totalBytes?: number;
  signal: Signal;
}

export interface IJoinPayload {
  preferredId?: number;
  nickname?: string;
}

export interface IJoinCallback {
  id: number;
  nickname: string;
}

export interface INearbyAnnouncePayload {
  nickname?: string;
  deviceLabel?: string;
}

export interface INearbyPeer {
  id: number;
  nickname: string;
  deviceLabel?: string;
  sameNetwork?: boolean;
}

export interface ICallAnsweredPayload {
  responderId: number;
  signal: Signal;
}

export interface IChatRelayPayload {
  peerIds: number[];
  id?: string;
  text: string;
  timestamp?: number;
}
