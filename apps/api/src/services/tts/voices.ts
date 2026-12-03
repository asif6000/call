import type { SupportedLanguage, VoiceOption } from "@voicebridge/shared";
import type { VoiceDefinition } from "./types";

/**
 * Stable public voice IDs. Provider-specific voice names are mapped internally.
 * Azure Bangla neural voices: bn-BD-NabanitaNeural (female),
 * bn-BD-PradeepNeural (male).
 */
export const VOICE_CATALOG: VoiceDefinition[] = [
  {
    id: "bn-BD-female",
    name: "Nabanita — Bangla (Female)",
    language: "bn",
    gender: "female",
    azureVoice: "bn-BD-NabanitaNeural",
    azureLanguage: "bn-BD",
  },
  {
    id: "bn-BD-male",
    name: "Pradeep — Bangla (Male)",
    language: "bn",
    gender: "male",
    azureVoice: "bn-BD-PradeepNeural",
    azureLanguage: "bn-BD",
  },
  {
    id: "en-US-female",
    name: "Jenny — English (Female)",
    language: "en",
    gender: "female",
    azureVoice: "en-US-JennyNeural",
    azureLanguage: "en-US",
  },
  {
    id: "en-US-male",
    name: "Guy — English (Male)",
    language: "en",
    gender: "male",
    azureVoice: "en-US-GuyNeural",
    azureLanguage: "en-US",
  },
];

export function getVoiceDefinition(voiceId: string): VoiceDefinition {
  const voice = VOICE_CATALOG.find((item) => item.id === voiceId);
  if (!voice) {
    const error = new Error(`Unknown voice: ${voiceId}`);
    (error as any).status = 400;
    throw error;
  }
  return voice;
}

export function getDefaultVoiceId(language: SupportedLanguage): string {
  return language === "en" ? "en-US-female" : "bn-BD-female";
}

export function toVoiceOptions(provider: string, available: boolean): VoiceOption[] {
  return VOICE_CATALOG.map((voice) => ({
    id: voice.id,
    name: voice.name,
    provider,
    language: voice.language,
    gender: voice.gender,
    available,
  }));
}
