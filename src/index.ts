import "dotenv/config";
import http from "http";
import express from "express";
import cors, { CorsOptions } from "cors";
import createDebug from "debug";
import { Server } from "socket.io";
import {
  ICallAnsweredPayload,
  ICallData,
  ICallInitData,
  IJoinCallback,
  IJoinPayload,
  INearbyAnnouncePayload,
  INearbyPeer,
} from "./interfaces/call";
import ConnectedClients from "./ConnectedClients";

const TWO_MINUTES_MS = 120_000;

const connectedClients = new ConnectedClients();

function resolveCorsOrigin(): CorsOptions["origin"] {
  // Optional opt-in allowlist via ALLOWED_ORIGINS (comma-separated URLs).
  // Intentionally ignores legacy CLIENT_HOSTNAME and defaults to "*" so
  // production deployments across domains/previews are never blocked by stale env vars.
  const strictRaw = (process.env.ALLOWED_ORIGINS || "").trim();
  if (!strictRaw || strictRaw === "*") return "*";

  const list = strictRaw
    .split(",")
    .map((entry) => entry.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (list.length === 0) return "*";

  const allowedSet = new Set(list);
  return (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }
    const clean = origin.trim().replace(/\/+$/, "");
    callback(null, allowedSet.has(clean));
  };
}

function broadcastDiscoveredPeers(): void {
  const allClients = connectedClients.getAll();
  if (allClients.length === 0) return;

  for (const recipient of allClients) {
    const others: INearbyPeer[] = [];
    for (const candidate of allClients) {
      if (candidate.id === recipient.id) continue;
      others.push({
        id: candidate.id,
        nickname: candidate.nickname,
        deviceLabel: candidate.deviceLabel,
        sameNetwork: candidate.networkKey === recipient.networkKey,
      });
    }
    recipient.socket.emit("nearby/peers", others);
  }
}

async function main() {
  const debug = createDebug("app");
  const PORT = Number(process.env.PORT) || 5000;
  const corsOptions: CorsOptions = {
    origin: resolveCorsOrigin(),
    methods: ["GET", "POST", "OPTIONS"],
    optionsSuccessStatus: 204,
  };

  const app = express();
  app.use(cors(corsOptions));

  app.get("/health", (_req, res) => {
    res.status(200).json({
      ok: true,
      clients: connectedClients.size,
      uptime: Math.floor(process.uptime()),
    });
  });

  const httpServer = http.createServer(app);
  httpServer.requestTimeout = TWO_MINUTES_MS;
  httpServer.keepAliveTimeout = TWO_MINUTES_MS;
  httpServer.headersTimeout = TWO_MINUTES_MS + 5_000;

  const io = new Server(httpServer, {
    cors: corsOptions,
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
      const nickname =
        payload && typeof payload === "object" ? payload.nickname : undefined;
      const client = connectedClients.add(socket, { preferredId, nickname });
      const callbackPayload: IJoinCallback = {
        id: client.id,
        nickname: client.autoNickname,
      };
      socket.emit("join/callback", callbackPayload);
      broadcastDiscoveredPeers();
    });

    socket.on("nearby/announce", (payload?: INearbyAnnouncePayload) => {
      if (!payload || typeof payload !== "object") return;
      const result = connectedClients.updateMeta(socket.id, payload);
      if (result?.changed) {
        broadcastDiscoveredPeers();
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

      if (caller.id === targetId) {
        return socket.emit("exception/callPeer", {
          type: "callingSelf",
          peerId: targetId,
        });
      }

      const callee = connectedClients.getById(targetId);
      if (!callee) {
        return socket.emit("exception/callPeer", {
          type: "deviceNotFound",
          peerId: targetId,
        });
      }

      const callPayload: ICallData = {
        callerId: caller.id,
        callerNickname:
          typeof call.callerNickname === "string"
            ? call.callerNickname.trim().slice(0, 32) || caller.nickname
            : caller.nickname,
        fileCount:
          typeof call.fileCount === "number" && Number.isFinite(call.fileCount)
            ? call.fileCount
            : undefined,
        totalBytes:
          typeof call.totalBytes === "number" && Number.isFinite(call.totalBytes)
            ? call.totalBytes
            : undefined,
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
          const callee = connectedClients.getBySocketId(socket.id);
          const caller = connectedClients.getById(error.payload.callerId);
          caller?.socket.emit("exception/callPeer", {
            type: "deviceBusy",
            peerId: callee?.id,
          });
        }
      }
    );

    socket.on("answerCall", (call?: ICallData) => {
      if (!call || typeof call !== "object" || call.signal == null) return;
      const callee = connectedClients.getBySocketId(socket.id);
      const caller = connectedClients.getById(call.callerId);

      if (!caller || !callee) return;

      const answered: ICallAnsweredPayload = {
        responderId: callee.id,
        signal: call.signal,
      };
      caller.socket.emit("callAnswered", answered);
      sigDebug(`c${callee.id}/${callee.socket.id} answered c${call.callerId}`);
    });

    socket.once("disconnect", () => {
      const removed = connectedClients.remove(socket.id);
      if (removed) {
        broadcastDiscoveredPeers();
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
