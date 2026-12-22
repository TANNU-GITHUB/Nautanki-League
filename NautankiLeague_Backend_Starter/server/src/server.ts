import { createServer, type Server as HttpServer } from "node:http";
import mongoose from "mongoose";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase } from "./config/database.js";
import { initializeSocketServer } from "./sockets/index.js";

let httpServer: HttpServer | undefined;

async function shutdown(signal: string): Promise<void> {
  console.log(`[server] ${signal} received. Shutting down gracefully...`);

  try {
    if (httpServer) {
      await new Promise<void>((resolve, reject) => {
        httpServer?.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    await mongoose.disconnect();
    console.log("[server] Shutdown complete.");
    process.exit(0);
  } catch (error) {
    console.error("[server] Error during shutdown:", error);
    process.exit(1);
  }
}

async function bootstrap(): Promise<void> {
  await connectDatabase();

  httpServer = createServer(app);
  const io = initializeSocketServer(httpServer);
  app.set("io", io);

  await new Promise<void>((resolve, reject) => {
    const activeServer = httpServer;
    if (!activeServer) {
      reject(new Error("HTTP server was not initialized."));
      return;
    }

    activeServer.once("error", reject);
    activeServer.listen(env.PORT, () => {
      activeServer.off("error", reject);
      resolve();
    });
  });

  console.log(`[server] Nautanki League API listening on http://localhost:${env.PORT}`);
  console.log(`[server] Allowed frontend origin: ${env.CLIENT_ORIGIN}`);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

bootstrap().catch((error: unknown) => {
  console.error("[server] Startup failed:", error);
  process.exit(1);
});
