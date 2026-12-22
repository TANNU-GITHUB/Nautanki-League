import type { ErrorRequestHandler } from "express";
import { env } from "../config/env.js";

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  console.error("[api] Request error:", error);

  const candidateStatus = Number(error?.statusCode ?? error?.status);
  const statusCode = Number.isInteger(candidateStatus)
    && candidateStatus >= 400
    && candidateStatus <= 599
    ? candidateStatus
    : 500;

  const message =
    env.NODE_ENV === "production" && statusCode >= 500
      ? "Internal server error."
      : error instanceof Error
        ? error.message
        : "An unexpected error occurred.";

  res.status(statusCode).json({
    error: {
      code: statusCode >= 500 ? "INTERNAL_SERVER_ERROR" : "REQUEST_ERROR",
      message
    }
  });
};
