import { Router } from "express";
import { z } from "zod";
import { requireAuth, getAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import {
  generateSpeech,
  getAvailableVoices,
  getTtsProvider,
  previewCallSpeech,
} from "../services/tts";
import { config } from "../config";
import { rateLimit } from "../lib/rateLimit";
import { AppError } from "../lib/errors";
import { recordAudit } from "../lib/audit";

export const voicesRouter = Router();

const languageSchema = z.enum(["bn", "en"]);
const speechSchema = z.object({
  text: z.string().min(1).max(2000),
  language: languageSchema.default("bn"),
  voice_id: z.string().max(80).optional(),
  voiceId: z.string().max(80).optional(),
  speed: z.coerce.number().min(0.5).max(2).default(1),
  include_disclosure: z.boolean().optional(),
  includeDisclosure: z.boolean().optional(),
});

function normalizeSpeechBody(body: z.infer<typeof speechSchema>) {
  return {
    text: body.text,
    language: body.language,
    voiceId: body.voice_id ?? body.voiceId,
    speed: body.speed,
    includeDisclosure: body.include_disclosure ?? body.includeDisclosure ?? false,
  };
}

voicesRouter.get(
  "/voices",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const voices = await getAvailableVoices();
    const provider = getTtsProvider();
    res.json({
      voices,
      provider: {
        name: provider.name,
        configured: provider.isConfigured(),
        is_mock: provider.name === "mock",
      },
      output_format: "audio/wav",
    });
  }),
);

async function enforcePreviewLimit(userId: string) {
  const limit = await rateLimit("tts-preview", userId, 30, 60);
  if (!limit.allowed) {
    throw new AppError(
      429,
      "RATE_LIMITED",
      `Too many audio previews. Try again in ${limit.retryAfter} seconds.`,
    );
  }
}

voicesRouter.post(
  "/voice/preview",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    await enforcePreviewLimit(auth.userId);
    const parsed = speechSchema.parse(req.body);
    const body = normalizeSpeechBody(parsed);
    const speech = await previewCallSpeech({
      text: body.text,
      language: body.language,
      voiceId: body.voiceId,
      speed: body.speed,
      includeDisclosure: body.includeDisclosure,
    });

    res.setHeader("Content-Type", speech.mimeType);
    res.setHeader("Content-Length", String(speech.audio.length));
    res.setHeader("X-Audio-Duration", String(speech.durationSeconds));
    res.setHeader("X-Voice-Id", speech.voiceId);
    res.setHeader("X-TTS-Provider", speech.provider);
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(speech.audio);
  }),
);

voicesRouter.post(
  "/voice/generate",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    await enforcePreviewLimit(auth.userId);
    const parsed = speechSchema.parse(req.body);
    const body = normalizeSpeechBody(parsed);
    const speech = await previewCallSpeech({
      text: body.text,
      language: body.language,
      voiceId: body.voiceId,
      speed: body.speed,
      includeDisclosure: body.includeDisclosure,
    });

    await recordAudit({
      userId: auth.userId,
      action: "voice.generate",
      entityType: "voice",
      entityId: speech.voiceId,
      metadata: { chars: body.text.length, provider: speech.provider },
      request: req,
    });

    res.json({
      audio_base64: speech.audio.toString("base64"),
      mime_type: speech.mimeType,
      duration_seconds: speech.durationSeconds,
      provider: speech.provider,
      voice_id: speech.voiceId,
      sample_rate: speech.sampleRate,
      bytes: speech.audio.length,
      estimated_cost: 0,
      rate_per_minute: config.telephony.ratePerMinute,
      currency: config.telephony.currency,
    });
  }),
);
