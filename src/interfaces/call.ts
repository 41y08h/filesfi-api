type Signal = unknown;

export interface ICallData {
  callerId: number;
  reconnectFromId?: number;
  signal: Signal;
}

export interface ICallInitData {
  peerId: number;
  reconnectFromId?: number;
  signal: Signal;
}

export interface IJoinPayload {
  preferredId?: number;
}

export interface INearbyAnnouncePayload {
  nickname?: string;
  deviceLabel?: string;
}

export interface INearbyPeer {
  id: number;
  nickname?: string;
  deviceLabel?: string;
}
