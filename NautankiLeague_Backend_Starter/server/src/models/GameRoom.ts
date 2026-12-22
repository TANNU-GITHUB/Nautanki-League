import { Schema, model, type InferSchemaType } from "mongoose";

const gameRoomSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, index: true },
    room: { type: Schema.Types.Mixed, required: true },
    // Secret acting prompt is stored separately and only emitted to the active performer.
    privatePrompt: { type: String, default: "" },
    // Tracks recently used prompt titles in this room to avoid repeats.
    usedPrompts: { type: [String], default: [] },
    // Maps authenticated guest IDs to player IDs without exposing session data in room snapshots.
    members: { type: Schema.Types.Mixed, required: true, default: {} }
  },
  { timestamps: true, minimize: false }
);

export type GameRoomRecord = InferSchemaType<typeof gameRoomSchema>;
export const GameRoom = model("GameRoom", gameRoomSchema);
