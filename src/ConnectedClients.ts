import { Socket } from "socket.io";
import generateNickname from "./utils/generateNickname";
import shortId from "./utils/shortId";

export interface Client {
  id: number;
  socket: Socket;
  networkKey: string;
  autoNickname: string;
  nickname: string;
  deviceLabel?: string;
}

function normalizeIp(raw: string): string {
  return raw.trim().replace(/^::ffff:/i, "");
}

function isLocalOrPrivateIp(ip: string): boolean {
  if (!ip) return false;
  if (ip === "127.0.0.1" || ip === "::1" || ip === "localhost") return true;
  if (
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    ip.startsWith("169.254.")
  ) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return true;
  if (/^fe80:/i.test(ip) || /^fc00:|^fd[0-9a-f]{2}:/i.test(ip)) return true;
  return false;
}

export function extractNetworkKey(socket: Socket): string {
  const forwarded = socket.handshake.headers["x-forwarded-for"];
  let rawIp = socket.handshake.address || "";

  if (typeof forwarded === "string" && forwarded.trim()) {
    rawIp = forwarded.split(",")[0];
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    rawIp = forwarded[0].split(",")[0];
  }

  const ip = normalizeIp(rawIp);
  if (!ip || isLocalOrPrivateIp(ip)) {
    return "local";
  }
  return ip;
}

export default class ConnectedClients {
  private bySocketId = new Map<string, Client>();
  private byId = new Map<number, Client>();
  private byNetwork = new Map<string, Set<Client>>();
  private usedIds = new Set<number>();

  get size(): number {
    return this.bySocketId.size;
  }

  private activeNicknameSet(excludeSocketId?: string): Set<string> {
    const names = new Set<string>();
    this.bySocketId.forEach((c) => {
      if (c.socket.id !== excludeSocketId && c.nickname) {
        names.add(c.nickname.toLowerCase());
      }
    });
    return names;
  }

  add(
    socket: Socket,
    options?: { preferredId?: number; nickname?: string }
  ): Client {
    const preferredId = options?.preferredId;
    const customNick =
      typeof options?.nickname === "string"
        ? options.nickname.trim().slice(0, 32)
        : "";

    const existing = this.bySocketId.get(socket.id);
    if (existing) {
      if (
        typeof preferredId === "number" &&
        Number.isInteger(preferredId) &&
        preferredId >= 100000 &&
        preferredId <= 999999 &&
        preferredId !== existing.id &&
        !this.usedIds.has(preferredId)
      ) {
        this.byId.delete(existing.id);
        this.usedIds.delete(existing.id);
        existing.id = preferredId;
        this.byId.set(existing.id, existing);
        this.usedIds.add(existing.id);
      }
      if (customNick) {
        existing.nickname = customNick;
      }
      return existing;
    }

    const validPreferred =
      typeof preferredId === "number" &&
      Number.isInteger(preferredId) &&
      preferredId >= 100000 &&
      preferredId <= 999999 &&
      !this.usedIds.has(preferredId)
        ? preferredId
        : undefined;

    const id = validPreferred ?? shortId(this.usedIds);
    const networkKey = extractNetworkKey(socket);
    const autoNickname = generateNickname(this.activeNicknameSet(socket.id));
    const nickname = customNick || autoNickname;
    const client: Client = {
      id,
      socket,
      networkKey,
      autoNickname,
      nickname,
    };

    this.usedIds.add(id);
    this.bySocketId.set(socket.id, client);
    this.byId.set(id, client);

    let group = this.byNetwork.get(networkKey);
    if (!group) {
      group = new Set<Client>();
      this.byNetwork.set(networkKey, group);
    }
    group.add(client);

    return client;
  }

  getBySocketId(socketId: string): Client | undefined {
    return this.bySocketId.get(socketId);
  }

  getById(id: number | string): Client | undefined {
    const numericId = typeof id === "number" ? id : Number(id);
    if (!Number.isInteger(numericId)) return undefined;
    return this.byId.get(numericId);
  }

  updateMeta(
    socketId: string,
    meta: { nickname?: string; deviceLabel?: string }
  ): { client: Client; changed: boolean } | undefined {
    const client = this.bySocketId.get(socketId);
    if (!client) return undefined;

    let changed = false;

    if (typeof meta.nickname === "string") {
      const clean = meta.nickname.trim().slice(0, 32);
      const nextNick = clean || client.autoNickname;
      if (nextNick !== client.nickname) {
        client.nickname = nextNick;
        changed = true;
      }
    }
    if (typeof meta.deviceLabel === "string") {
      const clean = meta.deviceLabel.trim().slice(0, 48) || undefined;
      if (clean !== client.deviceLabel) {
        client.deviceLabel = clean;
        changed = true;
      }
    }
    return { client, changed };
  }

  getAll(): Client[] {
    return Array.from(this.bySocketId.values());
  }

  getNearbyPeers(networkKey: string): Client[] {
    const group = this.byNetwork.get(networkKey);
    return group ? Array.from(group) : [];
  }

  remove(socketId: string): Client | undefined {
    const client = this.bySocketId.get(socketId);
    if (!client) return undefined;

    this.bySocketId.delete(socketId);
    this.byId.delete(client.id);
    this.usedIds.delete(client.id);

    const group = this.byNetwork.get(client.networkKey);
    if (group) {
      group.delete(client);
      if (group.size === 0) {
        this.byNetwork.delete(client.networkKey);
      }
    }

    return client;
  }
}
