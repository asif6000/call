import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { normalizeBdPhone, estimateSpeech, estimateCostCents } from "@voicebridge/shared";
import { requireAuth, getAuth, ownerScope } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import {
  cancelCall,
  createCallRequest,
  getCallDetails,
  listCalls,
  listLiveCalls,
} from "../services/calls";
import { config } from "../config";
import { rateLimit } from "../lib/rateLimit";
import { AppError, ValidationError } from "../lib/errors";
import { grantConsent, getConsentState, isNumberBlocked } from "../services/consent";
import { getVoiceDefaults } from "../services/settings";
import { getCallAudioForUser } from "../services/audio";
import { createSignedAudioUrl, findCallAudio } from "../services/audio";
import { recordAudit } from "../lib/audit";

export const callsRouter = Router();

const createCallSchema = z.object({
  recipient_number: z.string().min(5).max(25).optional(),
  recipientNumber: z.string().min(5).max(25).optional(),
  message: z.string().min(1).max(2000),
  language: z.enum(["bn", "en"]).default("bn"),
  voice_id: z.string().max(80).optional(),
  voiceId: z.string().max(80).optional(),
  speed: z.coerce.number().min(0.5).max(2).default(1),
  consent_confirmed: z.boolean().optional(),
  consentConfirmed: z.boolean().optional(),
  idempotency_key: z.string().min(8).max(200).optional(),
  idempotencyKey: z.string().min(8).max(200).optional(),
});

callsRouter.post(
  "/calls/estimate",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = z
      .object({
        message: z.string().min(1).max(2000),
        language: z.enum(["bn", "en"]).default("bn"),
        speed: z.coerce.number().min(0.5).max(2).default(1),
      })
      .parse(req.body);
    const settings = await getVoiceDefaults();
    const estimate = estimateSpeech(
      body.message,
      body.language,
      settings.charsPerSecond,
      body.speed,
    );
    const cost = estimateCostCents(estimate.totalSeconds, config.telephony.ratePerMinute) / 100;
    const { getWallet } = await import("../services/wallet");
    const wallet = await getWallet(auth.userId);
    res.json({
      ...estimate,
      estimated_cost: cost,
      rate_per_minute: config.telephony.ratePerMinute,
      currency: wallet.currency,
      wallet_balance: wallet.balance,
      rate_configured: config.telephony.ratePerMinute > 0,
      max_message_chars: settings.maxChars,
    });
  }),
);

callsRouter.post(
  "/calls",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const limit = await rateLimit("create-call", auth.userId, 30, 60);
    if (!limit.allowed) {
      throw new AppError(
        429,
        "RATE_LIMITED",
        `Too many call attempts. Try again in ${limit.retryAfter} seconds.`,
      );
    }

    const body = createCallSchema.parse(req.body);
    const recipient = body.recipient_number ?? body.recipientNumber;
    if (!recipient) throw new ValidationError("Recipient phone number is required");
    const consentConfirmed = body.consent_confirmed ?? body.consentConfirmed ?? false;
    if (!consentConfirmed) {
      throw new ValidationError(
        "Recipient consent confirmation is required before placing a call",
      );
    }

    const phone = normalizeBdPhone(recipient);
    if (!phone.ok) throw new ValidationError(phone.reason);

    if (await isNumberBlocked(phone.e164)) {
      throw new AppError(
        403,
        "RECIPIENT_BLOCKED",
        "Recipient is on the Do Not Call / blocked list",
      );
    }

    const settings = await getVoiceDefaults();
    const language = body.language;
    const voiceId =
      body.voice_id ??
      body.voiceId ??
      (language === "en" ? settings.en : settings.bn);
    const idempotencyKey =
      (req.headers["idempotency-key"] as string | undefined) ??
      body.idempotency_key ??
      body.idempotencyKey ??
      `dashboard:${auth.userId}:${crypto.randomUUID()}`;

    await grantConsent({
      userId: auth.userId,
      phone: phone.e164,
      source: "dashboard_confirmation",
      metadata: {
        ip: req.socket.remoteAddress ?? null,
        user_agent: req.headers["user-agent"] ?? null,
        at: new Date().toISOString(),
      },
    });

    const consent = await getConsentState(auth.userId, phone.e164);
    if (!consent.granted) {
      throw new AppError(403, "CONSENT_REQUIRED", consent.reason);
    }

    const result = await createCallRequest({
      userId: auth.userId,
      recipientNumber: phone.e164,
      message: body.message,
      language,
      voiceId,
      speed: body.speed,
      requestedVia: "dashboard",
      idempotencyKey,
      consentSource: consent.source ?? "dashboard_confirmation",
    });

    await recordAudit({
      userId: auth.userId,
      action: "call.create",
      entityType: "call_request",
      entityId: result.call.id,
      metadata: {
        recipient: phone.e164,
        language,
        voice_id: voiceId,
        duplicate: result.duplicate,
      },
      request: req,
    });

    res.status(result.duplicate ? 200 : 201).json({
      call: result.call,
      estimate: result.estimate,
      duplicate: result.duplicate,
    });
  }),
);

callsRouter.get(
  "/calls/live",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const items = await listLiveCalls(scope);
    res.json({ items });
  }),
);

callsRouter.get(
  "/calls",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const page = Math.max(Number(req.query.page ?? 1) || 1, 1);
    const pageSize = Math.min(Math.max(Number(req.query.page_size ?? req.query.pageSize ?? 20) || 20, 1), 100);
    const result = await listCalls(scope, {
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      from: typeof req.query.from === "string" ? req.query.from : undefined,
      to: typeof req.query.to === "string" ? req.query.to : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
      page,
      pageSize,
    });
    res.json(result);
  }),
);

callsRouter.get(
  "/calls/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const call = await getCallDetails(req.params.id, scope);
    let audioUrl: string | null = null;
    if (call.audio?.storage_path) {
      audioUrl = await createSignedAudioUrl(call.audio.storage_path);
    }
    res.json({ ...call, audio_url: audioUrl });
  }),
);

callsRouter.get(
  "/calls/:id/audio",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const audio = await getCallAudioForUser(req.params.id, scope);
    if (!audio) throw new AppError(404, "AUDIO_NOT_FOUND", "No audio found for this call");
    res.json({
      url: audio.url,
      expires_in_seconds: config.supabase.signedUrlTtl,
      duration_seconds: audio.audio.duration_seconds,
      mime_type: audio.audio.mime_type,
    });
  }),
);

callsRouter.post(
  "/calls/:id/cancel",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);
    const call = await cancelCall(req.params.id, scope);
    await recordAudit({
      userId: auth.userId,
      action: "call.cancel",
      entityType: "call_request",
      entityId: call.id,
      request: req,
    });
    res.json({ call });
  }),
);

callsRouter.get(
  "/calls/:id/audio-meta",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const audio = await getCallAudioForUser(req.params.id, scope);
    void findCallAudio;
    if (!audio) throw new AppError(404, "AUDIO_NOT_FOUND", "No audio found for this call");
    res.json(audio);
  }),
);
