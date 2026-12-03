import { Router } from "express";
import { config } from "../config";
import { redisPing } from "../lib/redis";
import { asyncHandler } from "../middleware/errorHandler";

export const healthRouter = Router();

healthRouter.get(
  "/health",
  asyncHandler(async (_req, res) => {
    const redis = config.queue.redisUrl ? await redisPing() : false;
    const providers = {
      sms: config.providers.sms,
      tts: config.providers.tts,
      telephony: config.providers.telephony,
    };
    const ready =
      config.supabase.configured &&
      providers.tts.configured &&
      providers.telephony.configured &&
      (config.queue.driver === "inline" || redis);

    res.json({
      status: ready ? "ok" : "degraded",
      service: "voicebridge-api",
      version: "1.0.0",
      environment: config.env,
      timestamp: new Date().toISOString(),
      supabase_configured: config.supabase.configured,
      redis_available: redis,
      queue_driver: config.queue.driver,
      providers,
    });
  }),
);
