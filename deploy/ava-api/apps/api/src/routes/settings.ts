import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireAdmin, getAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import {
  SETTING_DEFINITIONS,
  getSettingsMap,
  updateSettings,
} from "../services/settings";
import { config } from "../config";
import { getTtsProvider } from "../services/tts";
import { telephonyWebhookUrl } from "../services/telephony";
import { recordAudit } from "../lib/audit";

export const settingsRouter = Router();

settingsRouter.get(
  "/settings",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const settings = await getSettingsMap();
    const tts = getTtsProvider();
    res.json({
      settings,
      definitions: Object.fromEntries(
        Object.entries(SETTING_DEFINITIONS).map(([key, value]) => [
          key,
          { description: value.description, default: value.default },
        ]),
      ),
      providers: {
        sms: {
          ...config.providers.sms,
          inbound_webhook: `${config.publicApiUrl}/api/webhooks/sms/inbound`,
          signature_verification: config.sms.provider !== "mock" || Boolean(config.sms.webhookSecret),
        },
        tts: {
          ...config.providers.tts,
          runtime_provider: tts.name,
          output_format: "audio/wav",
        },
        telephony: {
          ...config.providers.telephony,
          from_number: config.telephony.fromNumber ?? null,
          status_webhook: telephonyWebhookUrl(),
          rate_per_minute: config.telephony.ratePerMinute,
          currency: config.telephony.currency,
          rate_configured: config.telephony.ratePerMinute > 0,
        },
      },
      environment: {
        node_env: config.env,
        queue_driver: config.queue.driver,
        redis_configured: Boolean(config.queue.redisUrl),
        supabase_configured: config.supabase.configured,
        public_api_url: config.publicApiUrl,
        web_app_url: config.webAppUrl,
      },
    });
  }),
);

settingsRouter.put(
  "/settings",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = z
      .object({ settings: z.record(z.string(), z.string()) })
      .parse(req.body);
    const settings = await updateSettings(body.settings, auth.userId);
    await recordAudit({
      userId: auth.userId,
      action: "settings.update",
      entityType: "system_settings",
      metadata: { keys: Object.keys(body.settings) },
      request: req,
    });
    res.json({ settings });
  }),
);
