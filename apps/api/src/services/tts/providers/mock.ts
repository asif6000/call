import type { VoiceOption } from "@voicebridge/shared";
import { config } from "../../../config";
import { ConfigurationError } from "../../../lib/errors";
import type { SpeechOptions, SpeechResult, TtsProvider } from "../types";
import { getVoiceDefinition, toVoiceOptions } from "../voices";
import { buildMockSpeech, parseWav } from "../wav";

export class MockTtsProvider implements TtsProvider {
  readonly name = "mock";

  isConfigured(): boolean {
    return !config.isProduction;
  }

  async listVoices(): Promise<VoiceOption[]> {
    return toVoiceOptions("mock", this.isConfigured());
  }

  async generate(options: SpeechOptions): Promise<SpeechResult> {
    if (!this.isConfigured()) {
      throw new ConfigurationError("Mock TTS is disabled in production");
    }
    getVoiceDefinition(options.voiceId);
    const characters = Array.from(options.text).length;
    const estimatedSeconds = Math.ceil(
      characters / Math.max(4, config.tts.charsPerSecond * options.speed),
    );
    const audio = buildMockSpeech(estimatedSeconds + 1);
    const metadata = parseWav(audio);
    return {
      audio,
      mimeType: "audio/wav",
      durationSeconds: metadata.durationSeconds,
      provider: this.name,
      voiceId: options.voiceId,
      sampleRate: metadata.sampleRate,
    };
  }
}
