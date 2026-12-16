import "dotenv/config";
import http from "http";
import express from "express";
import cors from "cors";
import createDebug from "debug";
import { Server } from "socket.io";
import {
  ICallData,
  ICallInitData,
  IJoinPayload,
  INearbyAnnouncePayload,
  INearbyPeer,
} from "./interfaces/call";
import ConnectedClients from "./ConnectedClients";

const TWO_MINUTES_MS = 120_000;

const connectedClients = new ConnectedClients();

function resolveAllowedOrigins(): string[] | true {
  const raw = (process.env.CLIENT_HOSTNAME || "").trim();
  if (!raw || raw === "*") return true;
  const list = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return list.length > 0 ? list : true;
}

function broadcastNearbyPeers(networkKey: string): void {
  const peersInNetwork = connectedClients.getNearbyPeers(networkKey);
  if (peersInNetwork.length === 0) return;

  for (const recipient of peersInNetwork) {
    const others: INearbyPeer[] = [];
    for (const candidate of peersInNetwork) {
      if (candidate.id === recipient.id) continue;
      others.push({
        id: candidate.id,
        nickname: candidate.nickname,
        deviceLabel: candidate.deviceLabel,
      });
    }
    recipient.socket.emit("nearby/peers", others);
  }
}

async function main() {
  const debug = createDebug("app");
  const PORT = Number(process.env.PORT) || 5000;
  const allowedOrigin = resolveAllowedOrigins();

  const app = express();
  app.use(cors({ origin: allowedOrigin, credentials: true }));

  app.get("/health", (_req, res) => {
    res.status(200).json({
      ok: true,
      clients: connectedClients.size,
      uptime: Math.floor(process.uptime()),
    });
  });

  const httpServer = http.createServer(app);
  // Keep HTTP and WebSocket connections tolerant of 2-minute idle / background pauses
  httpServer.requestTimeout = TWO_MINUTES_MS;
  httpServer.keepAliveTimeout = TWO_MINUTES_MS;
  httpServer.headersTimeout = TWO_MINUTES_MS + 5_000;

  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigin,
      methods: ["GET", "POST"],
      credentials: true,
    },
    pingTimeout: TWO_MINUTES_MS,
    pingInterval: 25_000,
    connectTimeout: TWO_MINUTES_MS,
    upgradeTimeout: 30_000,
    allowEIO3: true,
  });

  io.use((socket, next) => {
    connectedClients.add(socket);
    next();
  });

  io.on("connection", (socket) => {
    const sigDebug = createDebug("app:signaling");

    socket.on("join", (payload?: IJoinPayload) => {
      const preferredId =
        payload && typeof payload === "object"
          ? Number(payload.preferredId)
          : undefined;
      const client = connectedClients.add(socket, preferredId);
      socket.emit("join/callback", client.id);
      broadcastNearbyPeers(client.networkKey);
    });

    socket.on("nearby/announce", (payload?: INearbyAnnouncePayload) => {
      if (!payload || typeof payload !== "object") return;
      const updated = connectedClients.updateMeta(socket.id, payload);
      if (updated) {
        broadcastNearbyPeers(updated.networkKey);
      }
    });

    socket.on("callPeer", (call?: ICallInitData) => {
      const caller = connectedClients.getBySocketId(socket.id);
      if (!caller) return socket.disconnect();

      if (!call || typeof call !== "object" || call.signal == null) {
        return socket.emit("exception/callPeer", { type: "invalidRequest" });
      }

      const targetId = Number(call.peerId);
      if (!Number.isInteger(targetId)) {
        return socket.emit("exception/callPeer", { type: "deviceNotFound" });
      }

      // Stop connection to self
      if (caller.id === targetId) {
        return socket.emit("exception/callPeer", { type: "callingSelf" });
      }

      const callee = connectedClients.getById(targetId);
      if (!callee) {
        return socket.emit("exception/callPeer", { type: "deviceNotFound" });
      }

      const reconnectFromId =
        typeof call.reconnectFromId === "number" &&
        Number.isInteger(call.reconnectFromId)
          ? call.reconnectFromId
          : undefined;

      const callPayload: ICallData = {
        callerId: caller.id,
        reconnectFromId,
        signal: call.signal,
      };

      callee.socket.emit("peerIsCalling", callPayload);
      sigDebug(`c${caller.id}/${caller.socket.id} called c${targetId}`);
    });

    socket.on(
      "exception/peerIsCalling",
      (error?: { type?: string; payload?: { callerId?: number } }) => {
        if (!error || typeof error !== "object") return;
        if (error.type === "busy" && error.payload?.callerId !== undefined) {
          const caller = connectedClients.getById(error.payload.callerId);
          caller?.socket.emit("exception/callPeer", { type: "deviceBusy" });
        }
      }
    );

    socket.on("answerCall", (call?: ICallData) => {
      if (!call || typeof call !== "object" || call.signal == null) return;
      const callee = connectedClients.getBySocketId(socket.id);
      const caller = connectedClients.getById(call.callerId);

      if (!caller || !callee) return;

      caller.socket.emit("callAnswered", call.signal);
      sigDebug(`c${callee.id}/${callee.socket.id} answered c${call.callerId}`);
    });

    socket.once("disconnect", () => {
      const removed = connectedClients.remove(socket.id);
      if (removed) {
        broadcastNearbyPeers(removed.networkKey);
      }
    });
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(PORT, () => resolve());
  });

  debug(`Service started on PORT ${PORT}`);

  const shutdown = () => {
    io.close(() => {
      httpServer.close(() => {
        process.exit(0);
      });
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void main();
