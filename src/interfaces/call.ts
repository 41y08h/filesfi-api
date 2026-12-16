type Signal = unknown;

export interface ICallData {
  callerId: number;
  signal: Signal;
}

export interface ICallInitData {
  peerId: number;
  signal: Signal;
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
