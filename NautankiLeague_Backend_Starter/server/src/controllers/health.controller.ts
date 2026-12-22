import type { Request, Response } from "express";
import mongoose from "mongoose";

export function getHealth(_req: Request, res: Response): void {
  const databaseConnected = mongoose.connection.readyState === 1;

  res.status(databaseConnected ? 200 : 503).json({
    status: databaseConnected ? "ok" : "degraded",
    service: "nautanki-league-api",
    database: databaseConnected ? "connected" : "disconnected",
    timestamp: new Date().toISOString()
  });
}
