import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireAdmin, getAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { config } from "../config";
import { logger } from "../lib/logger";
import { db } from "../lib/supabase";
import { AppError, NotFoundError, ValidationError } from "../lib/errors";
import {
  acknowledgeCommand,
  assertSmsConfigured,
  receiveIncomingSMS,
  verifySMSWebhook,
} from "../services/sms";
import { processInboundSms } from "../services/sms/commandProcessor";
import {
  getTelephonyProviderByName,
  telephonyWebhookUrl,
} from "../services/telephony";
import { processTelephonyWebhook } from "../services/telephony/webhook";
import { mapTelephonyStatus } from "../services/telephony/types";
import { verifySignedPayload } from "../lib/signature";
import { createSignedAudioUrl, findCallAudio } from "../services/audio";
import { createMediaStreamToken, MEDIA_STREAM_PATH } from "../services/voice/mediaBridge";

export const webhooksRouter = Router();

webhooksRouter.post(
  "/webhooks/sms/inbound",
  asyncHandler(async (req, res) => {
    assertSmsConfigured();
    if (!verifySMSWebhook(req)) {
      logger.warn(
        { ip: req.socket.remoteAddress },
        "Rejected SMS webhook with invalid signature",
      );
      res.status(401).json({
        error: { code: "INVALID_SIGNATURE", message: "Invalid SMS webhook signature" },
      });
      return;
    }

    const incoming = receiveIncomingSMS(req);
    const result = await processInboundSms(incoming);
    res.status(200).json(acknowledgeCommand(result));
  }),
);

webhooksRouter.post(
  "/webhooks/telephony/:provider",
  asyncHandler(async (req, res) => {
    const providerName = req.params.provider;
    const provider = getTelephonyProviderByName(providerName);
    if (!provider) throw new NotFoundError("Telephony provider");

    if (!provider.verifyWebhook(req)) {
      logger.warn(
        { provider: providerName, ip: req.socket.remoteAddress },
        "Rejected telephony webhook with invalid signature",
      );
      res.status(401).json({
        error: { code: "INVALID_SIGNATURE", message: "Invalid telephony webhook signature" },
      });
      return;
    }

    const event = provider.parseWebhook(req);
    const result = await processTelephonyWebhook(providerName, event);
    res.status(200).json({
      ok: true,
      duplicate: result.duplicate,
      ignored: result.ignored,
      call_request_id: result.callRequestId,
      status: result.status,
    });
  }),
);

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function twimlHandler(req: any, res: any) {
  if (!config.telephony.webhookSecret) {
    throw new AppError(503, "NOT_CONFIGURED", "Telephony webhook secret is not configured");
  }
  const callId = typeof req.query.call === "string" ? req.query.call : "";
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (!callId || !verifySignedPayload(config.telephony.webhookSecret, `call:${callId}`, token)) {
    throw new AppError(403, "INVALID_AUDIO_TOKEN", "Invalid call audio token");
  }

  const { data: call, error } = await db()
    .from("call_requests")
    .select("id,status,conversation_mode")
    .eq("id", callId)
    .maybeSingle();
  if (error) throw error;
  if (!call) throw new NotFoundError("Call");

  res.type("application/xml");
  if (["cancelled", "failed", "completed", "busy", "no_answer"].includes(call.status)) {
    res.send("<Response><Hangup/></Response>");
    return;
  }

  // Realtime speech-to-speech calls bridge live audio to the AI voice engine.
  if (call.conversation_mode === "realtime") {
    const token = createMediaStreamToken(call.id);
    if (!token) {
      throw new AppError(
        503,
        "NOT_CONFIGURED",
        "VOICE_MEDIA_STREAM_SECRET is not configured for realtime calls",
      );
    }
    const wsUrl = config.publicApiUrl
      .replace(/^http:/, "ws:")
      .replace(/^https:/, "wss:");
    const streamUrl = `${wsUrl}${MEDIA_STREAM_PATH}?callRequestId=${encodeURIComponent(
      call.id,
    )}&token=${encodeURIComponent(token)}`;
    res.send(
      `<Response><Connect><Stream url="${escapeXml(streamUrl)}" track="inbound_track" /></Connect></Response>`,
    );
    return;
  }

  const audio = await findCallAudio(call.id);
  if (!audio) {
    logger.error({ callId }, "TwiML requested but call audio is missing");
    res.send("<Response><Hangup/></Response>");
    return;
  }

  const url = await createSignedAudioUrl(audio.storage_path);
  res.send(
    `<Response><Pause length="1"/><Play>${escapeXml(url)}</Play><Hangup/></Response>`,
  );
}

webhooksRouter.get(
  "/webhooks/telephony/twilio/voice",
  asyncHandler(twimlHandler),
);
webhooksRouter.post(
  "/webhooks/telephony/twilio/voice",
  asyncHandler(twimlHandler),
);

webhooksRouter.post(
  "/dev/telephony/simulate",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    if (config.isProduction || config.telephony.provider !== "mock") {
      throw new NotFoundError("Development simulator");
    }
    const auth = getAuth(req);
    void auth;
    const body = z
      .object({
        call_request_id: z.string().uuid().optional(),
        provider_call_id: z.string().optional(),
        status: z.enum([
          "queued",
          "ringing",
          "answered",
          "completed",
          "busy",
          "no_answer",
          "failed",
          "cancelled",
        ]),
        duration_seconds: z.coerce.number().min(0).max(7200).optional(),
        cost: z.coerce.number().min(0).optional(),
      })
      .parse(req.body);

    let log: any = null;
    if (body.call_request_id) {
      const { data } = await db()
        .from("call_logs")
        .select("*")
        .eq("call_request_id", body.call_request_id)
        .maybeSingle();
      log = data;
    } else if (body.provider_call_id) {
      const { data } = await db()
        .from("call_logs")
        .select("*")
        .eq("provider_call_id", body.provider_call_id)
        .maybeSingle();
      log = data;
    }
    if (!log?.provider_call_id) {
      throw new ValidationError("No provider call found to simulate");
    }

    const event = {
      eventId: `sim:${log.provider_call_id}:${body.status}`,
      eventType: body.status,
      providerCallId: log.provider_call_id,
      callRequestId: log.call_request_id,
      status: mapTelephonyStatus(body.status),
      durationSeconds: body.duration_seconds ?? (body.status === "completed" ? 15 : null),
      cost: body.cost ?? null,
      currency: config.telephony.currency,
      failureReason: ["failed", "busy", "no_answer"].includes(body.status)
        ? body.status
        : null,
      occurredAt: new Date().toISOString(),
      raw: { simulated: true, ...body },
    };

    const result = await processTelephonyWebhook("mock", event);
    res.json({ ...result, webhook_url: telephonyWebhookUrl() });
  }),
);
