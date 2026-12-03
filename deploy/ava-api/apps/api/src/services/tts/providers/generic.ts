import type { VoiceOption } from "@voicebridge/shared";
import { config } from "../../../config";
import { ConfigurationError, ProviderError, ValidationError } from "../../../lib/errors";
import type { SpeechOptions, SpeechResult, TtsProvider } from "../types";
import { getVoiceDefinition, toVoiceOptions } from "../voices";
import { parseWav } from "../wav";

/**
 * Generic TTS adapter contract:
 *   POST {TTS_PROVIDER_API_URL}
 *   Authorization: Bearer {TTS_PROVIDER_API_KEY}
 *   JSON: { text, language, voice, speed, output_format }
 * Response: raw audio/wav body, or JSON { audio_base64, mime_type }.
 * Output must be uncompressed PCM WAV for telephony playback.
 */
export class GenericTtsProvider implements TtsProvider {
  readonly name = "generic";

  isConfigured(): boolean {
    return Boolean(config.tts.apiUrl && config.tts.apiKey);
  }

  async listVoices(): Promise<VoiceOption[]> {
    return toVoiceOptions("generic", this.isConfigured());
  }

  async generate(options: SpeechOptions): Promise<SpeechResult> {
    if (!this.isConfigured()) {
      throw new ConfigurationError(
        "Generic TTS is not configured. Set TTS_PROVIDER_API_URL and TTS_PROVIDER_API_KEY.",
      );
    }
    getVoiceDefinition(options.voiceId);

    let response: Response;
    try {
      response = await fetch(config.tts.apiUrl!, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.tts.apiKey}`,
          "Content-Type": "application/json",
          Accept: "audio/wav, application/json",
        },
        body: JSON.stringify({
          text: options.text,
          language: options.language,
          voice: options.voiceId,
          speed: options.speed,
          output_format: "wav",
        }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw new ProviderError("TTS provider request failed", String(error));
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new ProviderError(
        `TTS provider returned HTTP ${response.status}`,
        detail.slice(0, 500),
      );
    }

    const contentType = response.headers.get("content-type") ?? "";
    let audio: Buffer;
    if (contentType.includes("json")) {
      const payload = (await response.json()) as {
        audio_base64?: string;
        mime_type?: string;
      };
      if (!payload.audio_base64) {
        throw new ProviderError("TTS provider JSON response is missing audio_base64");
      }
      if (payload.mime_type && !payload.mime_type.includes("wav")) {
        throw new ValidationError(
          `TTS provider returned unsupported audio type: ${payload.mime_type}. WAV is required.`,
        );
      }
      audio = Buffer.from(payload.audio_base64, "base64");
    } else if (contentType.includes("audio")) {
      audio = Buffer.from(await response.arrayBuffer());
    } else {
      throw new ValidationError(`Unexpected TTS response content type: ${contentType}`);
    }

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
