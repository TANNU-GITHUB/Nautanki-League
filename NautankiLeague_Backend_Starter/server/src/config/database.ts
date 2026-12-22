import mongoose from "mongoose";
import { env } from "./env.js";

export async function connectDatabase(): Promise<void> {
  mongoose.connection.on("error", (error) => {
    console.error("[database] MongoDB connection error:", error.message);
  });

  mongoose.connection.on("disconnected", () => {
    console.warn("[database] MongoDB disconnected.");
  });

  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10_000
  });

  console.log(
    `[database] Connected to MongoDB database: ${mongoose.connection.name}`
  );
}
