import { Server as SocketIOServer } from "socket.io";
import type { Server as HttpServer } from "node:http";
import { GuestSession } from "../models/GuestSession.js";
import { GameRoom } from "../models/GameRoom.js";
import { hashGuestToken } from "../middleware/guest.middleware.js";
import { env } from "../config/env.js";
import type { Room } from "../types/game.js";
import { sanitizeRoomForViewer } from "../utils/liveGame.js";

export function initializeSocketServer(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: { origin: env.CLIENT_ORIGIN, methods: ["GET", "POST", "PATCH", "DELETE"], credentials: true }
  });

  io.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth?.token === "string" ? socket.handshake.auth.token : "";
      if (!token) {
        socket.data.guestId = undefined;
        next();
        return;
      }
      const session = await GuestSession.findOne({ tokenHash: hashGuestToken(token), expiresAt: { $gt: new Date() } }).lean();
      if (!session) return next(new Error("Guest session expired"));
      socket.data.guestId = session.guestId;
      next();
    } catch (error) {
      next(error instanceof Error ? error : new Error("Socket authentication failed"));
    }
  });

  io.on("connection", (socket) => {
    socket.on("room:watch", async (payload: { roomCode?: string }) => {
      try {
        const code = String(payload?.roomCode ?? "").replace(/\s/g, "").toUpperCase();
        const previousRoomCode = String(socket.data.roomCode ?? "");
        const previousPlayerId = String(socket.data.playerId ?? "");
        if (previousRoomCode) socket.leave(previousRoomCode);
        if (previousPlayerId) socket.leave(`player:${previousPlayerId}`);
        const guestId = socket.data.guestId as string | undefined;
        if (!guestId || !/^[A-Z0-9]{6}$/.test(code)) {
          socket.emit("room:error", { message: "Join the room before watching it." });
          return;
        }
        const doc = await GameRoom.findOne({ code }).lean();
        const members = (doc?.members ?? {}) as Record<string, string>;
        const playerId = members[guestId];
        if (!doc || !playerId) {
          socket.emit("room:error", { message: "You are not a member of this room." });
          return;
        }
        socket.data.roomCode = code;
        socket.data.playerId = playerId;
        socket.join(code);
        socket.join(`player:${playerId}`);
        const room = doc.room as Room;
        socket.emit("room:updated", sanitizeRoomForViewer(room, playerId));
        // The acting prompt is private: only the active player's socket room receives it.
        if (room.status === "playing" && room.activePlayerIds[room.currentPlayerIndex] === playerId && doc.privatePrompt) {
          try {
            socket.emit("live:prompt", { ...JSON.parse(String(doc.privatePrompt)), turnEndsAt: room.turnEndsAt });
          } catch {
            socket.emit("room:error", { message: "The secret acting prompt could not be loaded." });
          }
        }
      } catch {
        socket.emit("room:error", { message: "Could not join the live room feed." });
      }
    });

    socket.on("room:unwatch", (payload: { roomCode?: string }) => {
      const code = String(payload?.roomCode ?? "").replace(/\s/g, "").toUpperCase();
      if (socket.data.roomCode === code) {
        socket.leave(code);
        socket.leave(`player:${String(socket.data.playerId ?? "")}`);
        socket.data.roomCode = undefined;
        socket.data.playerId = undefined;
      }
    });

    const relaySignal = (eventName: "rtc:offer" | "rtc:answer" | "rtc:ice-candidate", field: "description" | "candidate") => {
      socket.on(eventName, async (payload: Record<string, unknown>) => {
        try {
          const roomCode = String(payload?.roomCode ?? "").replace(/\s/g, "").toUpperCase();
          const targetPlayerId = String(payload?.targetPlayerId ?? "");
          const fromPlayerId = String(socket.data.playerId ?? "");
          if (!fromPlayerId || !targetPlayerId || socket.data.roomCode !== roomCode || !/^[A-Z0-9]{6}$/.test(roomCode)) return;
          const doc = await GameRoom.findOne({ code: roomCode }).lean();
          const members = (doc?.members ?? {}) as Record<string, string>;
          if (!doc || !Object.values(members).includes(fromPlayerId) || !Object.values(members).includes(targetPlayerId)) return;
          const value = payload[field];
          if (!value || typeof value !== "object") return;
          io.to(`player:${targetPlayerId}`).emit(eventName, { fromPlayerId, [field]: value });
        } catch {
          socket.emit("room:error", { message: "Could not establish a live video connection." });
        }
      });
    };

    relaySignal("rtc:offer", "description");
    relaySignal("rtc:answer", "description");
    relaySignal("rtc:ice-candidate", "candidate");

    socket.on("disconnect", (reason) => {
      console.log(`[socket] Client disconnected: ${socket.id} (${reason})`);
    });
  });

  return io;
}
