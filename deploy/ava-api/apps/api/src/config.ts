import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

const envCandidates = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../../.env"),
  path.resolve(__dirname, "../../../.env"),
];

for (const file of envCandidates) {
  if (fs.existsSync(file)) {
    dotenv.config({ path: file, override: false });
  }
}

const emptyToUndefined = (value: unknown) =>
  value === "" || value === undefined || value === null ? undefined : value;

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());
const optionalNumber = z.preprocess(
  emptyToUndefined,
  z.coerce.number().optional(),
);
const booleanish = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (value === undefined || value === "") return defaultValue;
    if (typeof value === "boolean") return value;
    return String(value).toLowerCase() === "true" || String(value) === "1";
  }, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().default(4000),
  // Passenger (cPanel Node.js apps) injects PORT; it wins over API_PORT.
  PORT: optionalNumber,
  ALLOW_INLINE_QUEUE_PRODUCTION: booleanish(false),
  TICK_SECRET: optionalString,
  WEB_APP_URL: z.string().default("http://localhost:3000"),
  PUBLIC_API_URL: z.string().default("http://localhost:4000"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),

  NEXT_PUBLIC_SUPABASE_URL: optionalString,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optionalString,
  SUPABASE_SERVICE_ROLE_KEY: optionalString,
  SUPABASE_AUDIO_BUCKET: z.string().default("call-audio"),
  SUPABASE_AUDIO_SIGNED_URL_TTL_SECONDS: z.coerce.number().default(3600),

  SMS_PROVIDER: z.enum(["generic", "mock"]).default("mock"),
  SMS_PROVIDER_NAME: optionalString,
  SMS_PROVIDER_API_URL: optionalString,
  SMS_PROVIDER_API_KEY: optionalString,
  SMS_WEBHOOK_SECRET: optionalString,
  SMS_ALLOW_UNSIGNED: booleanish(false),
  SMS_RATE_LIMIT_PER_HOUR: z.coerce.number().default(10),

  TTS_PROVIDER: z.enum(["azure", "generic", "mock"]).default("mock"),
  TTS_PROVIDER_API_KEY: optionalString,
  TTS_PROVIDER_API_URL: optionalString,
  TTS_PROVIDER_REGION: optionalString,
  TTS_OUTPUT_FORMAT: z.string().default("riff-8khz-16bit-mono-pcm"),
  TTS_MAX_MESSAGE_CHARS: z.coerce.number().default(1000),
  TTS_CHARS_PER_SECOND: z.coerce.number().default(12),

  TELEPHONY_PROVIDER: z.enum(["twilio", "generic", "mock"]).default("mock"),
  TELEPHONY_API_URL: optionalString,
  TELEPHONY_API_KEY: optionalString,
  TELEPHONY_ACCOUNT_SID: optionalString,
  TELEPHONY_FROM_NUMBER: optionalString,
  TELEPHONY_WEBHOOK_SECRET: optionalString,
  TELEPHONY_RATE_PER_MINUTE: z.coerce.number().default(0),
  TELEPHONY_CURRENCY: z.string().default("USD"),

  // Realtime AI voice (speech-to-speech)
  VOICE_PROVIDER: z.enum(["openai_realtime", "mock"]).default("mock"),
  OPENAI_API_KEY: optionalString,
  OPENAI_BASE_URL: z.string().default("https://api.openai.com"),
  OPENAI_REALTIME_MODEL: z.string().default("gpt-4o-realtime-preview"),
  OPENAI_CHAT_MODEL: z.string().default("gpt-4o-mini"),
  OPENAI_TRANSCRIPTION_MODEL: z.string().default("gpt-4o-transcribe"),
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_BASE_URL: z.string().default("https://openrouter.ai/api/v1"),
  OPENROUTER_MODEL: z.string().default("openai/gpt-4o-mini"),
  VOICE_MEDIA_STREAM_SECRET: optionalString,
  VOICE_RATE_PER_MINUTE: z.coerce.number().default(0),
  TRANSCRIPTION_RATE_PER_MINUTE: z.coerce.number().default(0),
  RECORDING_STORAGE_RATE_PER_GB_MONTH: z.coerce.number().default(0),

  QUEUE_DRIVER: z.enum(["bullmq", "inline"]).default("bullmq"),
  REDIS_URL: optionalString,
  WORKER_CONCURRENCY: z.coerce.number().default(2),

  API_RATE_LIMIT_PER_MINUTE: z.coerce.number().default(120),
  WEBHOOK_MAX_AGE_SECONDS: z.coerce.number().default(300),
  CALL_MIN_WALLET_BALANCE: z.coerce.number().default(0),
  LOG_LEVEL: z.string().default("info"),

  SEED_ADMIN_EMAIL: optionalString,
  SEED_ADMIN_PASSWORD: optionalString,
  SEED_ADMIN_NAME: optionalString,
  SEED_SENDER_NUMBER: optionalString,
  SEED_RECIPIENT_NUMBER: optionalString,
  SEED_WALLET_BALANCE: optionalNumber,
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${issues}`);
}

const env = parsed.data;
const isProduction = env.NODE_ENV === "production";

export interface ProviderStatus {
  provider: string;
  configured: boolean;
  missing: string[];
}

function smsStatus(): ProviderStatus {
  if (env.SMS_PROVIDER === "mock") {
    return { provider: "mock", configured: !isProduction, missing: isProduction ? ["SMS_PROVIDER=generic"] : [] };
  }
  const missing: string[] = [];
  if (!env.SMS_WEBHOOK_SECRET) missing.push("SMS_WEBHOOK_SECRET");
  return { provider: "generic", configured: missing.length === 0, missing };
}

function ttsStatus(): ProviderStatus {
  if (env.TTS_PROVIDER === "azure") {
    const missing: string[] = [];
    if (!env.TTS_PROVIDER_API_KEY) missing.push("TTS_PROVIDER_API_KEY");
    if (!env.TTS_PROVIDER_REGION && !env.TTS_PROVIDER_API_URL)
      missing.push("TTS_PROVIDER_REGION");
    return { provider: "azure", configured: missing.length === 0, missing };
  }
  if (env.TTS_PROVIDER === "generic") {
    const missing: string[] = [];
    if (!env.TTS_PROVIDER_API_URL) missing.push("TTS_PROVIDER_API_URL");
    if (!env.TTS_PROVIDER_API_KEY) missing.push("TTS_PROVIDER_API_KEY");
    return { provider: "generic", configured: missing.length === 0, missing };
  }
  return { provider: "mock", configured: !isProduction, missing: isProduction ? ["TTS_PROVIDER=azure|generic"] : [] };
}

function telephonyStatus(): ProviderStatus {
  if (env.TELEPHONY_PROVIDER === "twilio") {
    const missing: string[] = [];
    if (!env.TELEPHONY_ACCOUNT_SID) missing.push("TELEPHONY_ACCOUNT_SID");
    if (!env.TELEPHONY_API_KEY) missing.push("TELEPHONY_API_KEY (auth token)");
    if (!env.TELEPHONY_FROM_NUMBER) missing.push("TELEPHONY_FROM_NUMBER");
    if (!env.TELEPHONY_WEBHOOK_SECRET) missing.push("TELEPHONY_WEBHOOK_SECRET");
    return { provider: "twilio", configured: missing.length === 0, missing };
  }
  if (env.TELEPHONY_PROVIDER === "generic") {
    const missing: string[] = [];
    if (!env.TELEPHONY_API_URL) missing.push("TELEPHONY_API_URL");
    if (!env.TELEPHONY_API_KEY) missing.push("TELEPHONY_API_KEY");
    if (!env.TELEPHONY_FROM_NUMBER) missing.push("TELEPHONY_FROM_NUMBER");
    if (!env.TELEPHONY_WEBHOOK_SECRET) missing.push("TELEPHONY_WEBHOOK_SECRET");
    return { provider: "generic", configured: missing.length === 0, missing };
  }
  return {
    provider: "mock",
    configured: !isProduction,
    missing: isProduction ? ["TELEPHONY_PROVIDER=twilio|generic"] : [],
  };
}

function voiceStatus(): ProviderStatus {
  if (env.VOICE_PROVIDER === "openai_realtime") {
    const missing: string[] = [];
    if (!env.OPENAI_API_KEY) missing.push("OPENAI_API_KEY");
    if (!env.VOICE_MEDIA_STREAM_SECRET) missing.push("VOICE_MEDIA_STREAM_SECRET");
    return { provider: "openai_realtime", configured: missing.length === 0, missing };
  }
  return {
    provider: "mock",
    configured: !isProduction,
    missing: isProduction ? ["VOICE_PROVIDER=openai_realtime"] : [],
  };
}

export const config = {
  env: env.NODE_ENV,
  isProduction,
  isTest: env.NODE_ENV === "test",
  port: env.PORT ?? env.API_PORT,
  tickSecret: env.TICK_SECRET,
  allowInlineQueueProduction: env.ALLOW_INLINE_QUEUE_PRODUCTION,
  webAppUrl: env.WEB_APP_URL,
  publicApiUrl: env.PUBLIC_API_URL.replace(/\/$/, ""),
  corsOrigins: env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean),
  logLevel: env.LOG_LEVEL,

  supabase: {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    audioBucket: env.SUPABASE_AUDIO_BUCKET,
    signedUrlTtl: env.SUPABASE_AUDIO_SIGNED_URL_TTL_SECONDS,
    get configured() {
      return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
    },
  },

  sms: {
    provider: env.SMS_PROVIDER,
    name: env.SMS_PROVIDER_NAME ?? env.SMS_PROVIDER,
    apiUrl: env.SMS_PROVIDER_API_URL,
    apiKey: env.SMS_PROVIDER_API_KEY,
    webhookSecret: env.SMS_WEBHOOK_SECRET,
    allowUnsigned: env.SMS_ALLOW_UNSIGNED,
    rateLimitPerHour: env.SMS_RATE_LIMIT_PER_HOUR,
  },

  tts: {
    provider: env.TTS_PROVIDER,
    apiKey: env.TTS_PROVIDER_API_KEY,
    apiUrl: env.TTS_PROVIDER_API_URL,
    region: env.TTS_PROVIDER_REGION,
    outputFormat: env.TTS_OUTPUT_FORMAT,
    maxChars: env.TTS_MAX_MESSAGE_CHARS,
    charsPerSecond: env.TTS_CHARS_PER_SECOND,
  },

  telephony: {
    provider: env.TELEPHONY_PROVIDER,
    apiUrl: env.TELEPHONY_API_URL,
    apiKey: env.TELEPHONY_API_KEY,
    accountSid: env.TELEPHONY_ACCOUNT_SID,
    fromNumber: env.TELEPHONY_FROM_NUMBER,
    webhookSecret: env.TELEPHONY_WEBHOOK_SECRET,
    ratePerMinute: env.TELEPHONY_RATE_PER_MINUTE,
    currency: env.TELEPHONY_CURRENCY,
  },

  voice: {
    provider: env.VOICE_PROVIDER,
    openaiApiKey: env.OPENAI_API_KEY,
    openaiBaseUrl: env.OPENAI_BASE_URL,
    openaiRealtimeModel: env.OPENAI_REALTIME_MODEL,
    openaiChatModel: env.OPENAI_CHAT_MODEL,
    transcriptionModel: env.OPENAI_TRANSCRIPTION_MODEL,
    openrouterApiKey: env.OPENROUTER_API_KEY,
    openrouterBaseUrl: env.OPENROUTER_BASE_URL,
    openrouterModel: env.OPENROUTER_MODEL,
    mediaStreamSecret: env.VOICE_MEDIA_STREAM_SECRET,
    aiVoiceRatePerMinute: env.VOICE_RATE_PER_MINUTE,
    transcriptionRatePerMinute: env.TRANSCRIPTION_RATE_PER_MINUTE,
    recordingStorageRatePerGbMonth: env.RECORDING_STORAGE_RATE_PER_GB_MONTH,
    get openAiConfigured() {
      return Boolean(env.OPENAI_API_KEY);
    },
    get realtimeConfigured() {
      return Boolean(env.OPENAI_API_KEY && env.VOICE_MEDIA_STREAM_SECRET);
    },
  },

  queue: {
    driver: env.QUEUE_DRIVER,
    redisUrl: env.REDIS_URL,
    concurrency: env.WORKER_CONCURRENCY,
  },

  rateLimit: {
    apiPerMinute: env.API_RATE_LIMIT_PER_MINUTE,
    webhookMaxAgeSeconds: env.WEBHOOK_MAX_AGE_SECONDS,
    minWalletBalance: env.CALL_MIN_WALLET_BALANCE,
  },

  seed: {
    adminEmail: env.SEED_ADMIN_EMAIL,
    adminPassword: env.SEED_ADMIN_PASSWORD,
    adminName: env.SEED_ADMIN_NAME,
    senderNumber: env.SEED_SENDER_NUMBER,
    recipientNumber: env.SEED_RECIPIENT_NUMBER,
    walletBalance: env.SEED_WALLET_BALANCE,
  },

  providers: {
    sms: smsStatus(),
    tts: ttsStatus(),
    telephony: telephonyStatus(),
    voice: voiceStatus(),
  },
};

export function assertProductionSafety(): string[] {
  const warnings: string[] = [];
  if (!isProduction) return warnings;

  if (env.SMS_PROVIDER === "mock") warnings.push("SMS provider is mock in production");
  if (env.TTS_PROVIDER === "mock") warnings.push("TTS provider is mock in production");
  if (env.TELEPHONY_PROVIDER === "mock") warnings.push("Telephony provider is mock in production");
  if (env.QUEUE_DRIVER === "inline") {
    // Shared hosting (cPanel/Passenger) cannot run a persistent BullMQ worker.
    // An explicit opt-in flag allows the single-process inline queue there.
    if (env.ALLOW_INLINE_QUEUE_PRODUCTION) {
      if (!env.TICK_SECRET) {
        throw new Error(
          "ALLOW_INLINE_QUEUE_PRODUCTION requires TICK_SECRET (used to authorize the cron-driven campaign tick endpoint)",
        );
      }
    } else {
      warnings.push("Queue driver is inline in production");
    }
  }
  // NOTE: VOICE_PROVIDER=mock is not rejected here — scripted-audio calls remain a
  // valid production mode. Realtime sessions refuse to start when the voice
  // provider is not genuinely configured (see startRealtimeSession).

  if (warnings.length > 0) {
    throw new Error(
      `Production configuration rejected: ${warnings.join("; ")}. Configure real providers.`,
    );
  }

  if (env.SMS_WEBHOOK_SECRET === "change-me-sms-webhook-secret") {
    throw new Error("SMS_WEBHOOK_SECRET must be changed in production");
  }
  if (env.TELEPHONY_WEBHOOK_SECRET === "change-me-telephony-webhook-secret") {
    throw new Error("TELEPHONY_WEBHOOK_SECRET must be changed in production");
  }
  if (!config.supabase.configured) {
    throw new Error("Supabase credentials are not configured");
  }
  return warnings;
}

export type AppConfig = typeof config;
