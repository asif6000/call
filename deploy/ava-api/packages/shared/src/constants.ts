export const AI_DISCLOSURE_BN =
  "আপনাকে একটি স্বয়ংক্রিয় AI ভয়েস কল করা হয়েছে।";

export const AI_DISCLOSURE_EN =
  "This is an automated AI voice call.";

export type SupportedLanguage = "bn" | "en";

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  bn: "বাংলা (Bangla)",
  en: "English",
};

/** Build the exact script played on the call: disclosure first, then message. */
export function buildCallScript(message: string, language: SupportedLanguage = "bn"): string {
  const disclosure = language === "bn" ? AI_DISCLOSURE_BN : AI_DISCLOSURE_EN;
  return `${disclosure}\n\n${message.trim()}`;
}

export interface SpeechEstimate {
  speechSeconds: number;
  totalSeconds: number;
  charCount: number;
}

/**
 * Rough duration estimate used for wallet holds and UI estimates.
 * It is intentionally conservative and can be tuned via TTS_CHARS_PER_SECOND.
 */
export function estimateSpeech(
  message: string,
  language: SupportedLanguage = "bn",
  charsPerSecond = 12,
  speed = 1,
): SpeechEstimate {
  const script = buildCallScript(message, language);
  const charCount = Array.from(script).length;
  const rate = Math.max(4, charsPerSecond * Math.min(Math.max(speed, 0.5), 2));
  const speechSeconds = Math.ceil(charCount / rate) + 3; // pauses + disclosure
  const totalSeconds = speechSeconds + 10; // ringing/setup allowance
  return { speechSeconds, totalSeconds, charCount };
}

export function estimateCostCents(
  totalSeconds: number,
  ratePerMinute: number,
): number {
  if (!ratePerMinute || ratePerMinute <= 0) return 0;
  return Math.ceil((totalSeconds / 60) * ratePerMinute * 100);
}

export const CALL_STATUSES = [
  "queued",
  "processing",
  "ringing",
  "answered",
  "completed",
  "busy",
  "no_answer",
  "failed",
  "cancelled",
] as const;

export type CallStatus = (typeof CALL_STATUSES)[number];

export const TERMINAL_CALL_STATUSES: ReadonlySet<CallStatus> = new Set([
  "completed",
  "busy",
  "no_answer",
  "failed",
  "cancelled",
]);

export const SMS_PROCESSING_STATUSES = [
  "received",
  "rejected",
  "queued",
  "processing",
  "completed",
  "failed",
] as const;

export type SmsProcessingStatus = (typeof SMS_PROCESSING_STATUSES)[number];

export const ROLES = ["admin", "operator"] as const;
export type AppRole = (typeof ROLES)[number];
