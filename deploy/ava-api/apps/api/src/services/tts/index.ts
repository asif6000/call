import type { SupportedLanguage, VoiceOption } from "@voicebridge/shared";
import { buildCallScript, estimateSpeech } from "@voicebridge/shared";
import { config } from "../../config";
import { ValidationError } from "../../lib/errors";
import type { SpeechResult, TtsProvider } from "./types";
import { MockTtsProvider } from "./providers/mock";
import { AzureTtsProvider } from "./providers/azure";
import { GenericTtsProvider } from "./providers/generic";
import { getDefaultVoiceId, getVoiceDefinition } from "./voices";

let provider: TtsProvider | null = null;

export function getTtsProvider(): TtsProvider {
  if (provider) return provider;
  switch (config.tts.provider) {
    case "azure":
      provider = new AzureTtsProvider();
      break;
    case "generic":
      provider = new GenericTtsProvider();
      break;
    default:
      provider = new MockTtsProvider();
  }
  return provider;
}

export function resetTtsProvider(): void {
  provider = null;
}

export async function getAvailableVoices(): Promise<VoiceOption[]> {
  return getTtsProvider().listVoices();
}

export interface GenerateSpeechInput {
  text: string;
  language: SupportedLanguage;
  voiceId?: string;
  speed?: number;
}

export async function generateSpeech(input: GenerateSpeechInput): Promise<SpeechResult> {
  const text = input.text?.trim();
  if (!text) throw new ValidationError("Text is required");
  const scriptOverhead = buildCallScript("", input.language).length + 50;
  if (Array.from(text).length > config.tts.maxChars + scriptOverhead) {
    throw new ValidationError(
      `Text exceeds the maximum of ${config.tts.maxChars} characters`,
    );
  }
  const speed = Math.min(Math.max(input.speed ?? 1, 0.5), 2);
  const voiceId = input.voiceId ?? getDefaultVoiceId(input.language);
  getVoiceDefinition(voiceId);

  return getTtsProvider().generate({
    text,
    language: input.language,
    voiceId,
    speed,
  });
}

/**
 * Preview the exact audio a recipient would hear (disclosure + message).
 */
export async function previewCallSpeech(
  input: GenerateSpeechInput & { includeDisclosure?: boolean },
): Promise<SpeechResult> {
  const text = input.includeDisclosure
    ? buildCallScript(input.text, input.language)
    : input.text;
  return generateSpeech({ ...input, text });
}

export function estimateCallDuration(
  message: string,
  language: SupportedLanguage,
): { speechSeconds: number; totalSeconds: number; charCount: number } {
  return estimateSpeech(
    message,
    language,
    config.tts.charsPerSecond,
    1,
  );
}

export { getDefaultVoiceId };
