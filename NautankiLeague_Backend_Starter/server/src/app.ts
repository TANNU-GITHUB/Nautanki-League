import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import healthRouter from "./routes/health.routes.js";
import gameRouter from "./routes/game.routes.js";
import { notFoundHandler } from "./middleware/not-found.middleware.js";
import { errorHandler } from "./middleware/error.middleware.js";

export const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true
  })
);
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => {
  res.status(200).json({
    name: "Nautanki League API",
    message: "The backend is running. Visit /health to check service status."
  });
});

app.use(healthRouter);
app.use(gameRouter);
app.use(notFoundHandler);
app.use(errorHandler);
