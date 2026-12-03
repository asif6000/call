import type { SupportedLanguage, VoiceOption } from "@voicebridge/shared";

export interface SpeechOptions {
  text: string;
  language: SupportedLanguage;
  voiceId: string;
  speed: number;
}

export interface SpeechResult {
  audio: Buffer;
  mimeType: "audio/wav";
  durationSeconds: number;
  provider: string;
  voiceId: string;
  sampleRate: number;
}

export interface TtsProvider {
  readonly name: string;
  isConfigured(): boolean;
  generate(options: SpeechOptions): Promise<SpeechResult>;
  listVoices(): Promise<VoiceOption[]>;
}

export interface VoiceDefinition {
  id: string;
  name: string;
  language: SupportedLanguage;
  gender: "male" | "female" | "neutral";
  azureVoice?: string;
  azureLanguage?: string;
}
