import { Schema, model, type InferSchemaType } from "mongoose";

const guestSessionSchema = new Schema(
  {
    guestId: { type: String, required: true, unique: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    displayName: { type: String, required: true, trim: true, minlength: 2, maxlength: 18 },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }
  },
  { timestamps: true }
);

export type GuestSessionRecord = InferSchemaType<typeof guestSessionSchema>;
export const GuestSession = model("GuestSession", guestSessionSchema);
