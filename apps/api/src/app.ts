import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { apiRouter } from "./routes";
import { healthRouter } from "./routes/health";
import { config } from "./config";
import { logger } from "./lib/logger";
import { rateLimit } from "./lib/rateLimit";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { clientIp } from "./lib/audit";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false,
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (config.corsOrigins.includes(origin)) return callback(null, true);
        return callback(new Error("Origin not allowed by CORS"));
      },
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Authorization",
        "Content-Type",
        "Idempotency-Key",
        "X-Request-Id",
        "X-Sms-Signature",
        "X-Sms-Timestamp",
        "X-Telephony-Signature",
        "X-Telephony-Timestamp",
        "X-Twilio-Signature",
      ],
      exposedHeaders: [
        "X-Audio-Duration",
        "X-Voice-Id",
        "X-TTS-Provider",
        "X-Request-Id",
        "Content-Disposition",
      ],
      maxAge: 600,
    }),
  );

  app.use(
    pinoHttp({
      logger,
      genReqId(req, res) {
        const id =
          (req.headers["x-request-id"] as string | undefined) ??
          crypto.randomUUID();
        res.setHeader("X-Request-Id", id);
        return id;
      },
      autoLogging: {
        ignore: (req) => req.url === "/health" || req.url === "/api/health",
      },
      customLogLevel(_req, res, err) {
        if (err || res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
    }),
  );

  app.use(
    express.json({
      limit: "2mb",
      verify(req, _res, buffer) {
        (req as express.Request).rawBody = Buffer.from(buffer);
      },
    }),
  );
  app.use(
    express.urlencoded({
      extended: false,
      limit: "1mb",
      verify(req, _res, buffer) {
        (req as express.Request).rawBody = Buffer.from(buffer);
      },
    }),
  );

  app.use(healthRouter);

  app.use("/api", async (req, res, next) => {
    if (req.path.startsWith("/webhooks/") || req.path === "/health") {
      next();
      return;
    }
    try {
      const result = await rateLimit(
        "api-ip",
        clientIp(req),
        config.rateLimit.apiPerMinute,
        60,
      );
      if (!result.allowed) {
        res.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Please slow down.",
          },
        });
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  });

  app.use("/api", apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
