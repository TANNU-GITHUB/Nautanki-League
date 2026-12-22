import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { GuestSession } from "../models/GuestSession.js";

export type GuestContext = { guestId: string; displayName: string };
export type GuestRequest = Request & { guest: GuestContext };

export function hashGuestToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function requireGuest(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.header("x-guest-token");
    if (!token || token.length < 24) {
      res.status(401).json({ message: "A guest session is required. Please rejoin the room." });
      return;
    }

    const session = await GuestSession.findOne({
      tokenHash: hashGuestToken(token),
      expiresAt: { $gt: new Date() }
    }).lean();

    if (!session) {
      res.status(401).json({ message: "Your guest session has expired. Please rejoin the room." });
      return;
    }

    (req as GuestRequest).guest = {
      guestId: session.guestId,
      displayName: session.displayName
    };
    next();
  } catch (error) {
    next(error);
  }
}
