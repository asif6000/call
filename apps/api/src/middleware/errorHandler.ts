import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: `Route ${req.method} ${req.path} not found`,
    },
  });
}

export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (error instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    });
    return;
  }

  if (error instanceof AppError) {
    if (error.status >= 500) {
      logger.error(
        { err: error, code: error.code, reqId: req.id, path: req.path },
        error.message,
      );
    }
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.expose ? error.message : "Internal server error",
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
    });
    return;
  }

  const maybeDbError = error as { code?: string; message?: string; details?: string };
  if (maybeDbError?.code === "23505") {
    res.status(409).json({
      error: {
        code: "CONFLICT",
        message: "A record with these unique values already exists",
      },
    });
    return;
  }

  logger.error(
    { err: error, reqId: req.id, path: req.path, method: req.method },
    "Unhandled request error",
  );
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred. Please contact support.",
    },
  });
}

export function asyncHandler<T extends Request>(
  fn: (req: T, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: T, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
