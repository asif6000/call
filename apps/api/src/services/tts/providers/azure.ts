import type { VoiceOption } from "@voicebridge/shared";
import { config } from "../../../config";
import { ConfigurationError, ProviderError, ValidationError } from "../../../lib/errors";
import type { SpeechOptions, SpeechResult, TtsProvider } from "../types";
import { getVoiceDefinition, toVoiceOptions } from "../voices";
import { parseWav } from "../wav";

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export class AzureTtsProvider implements TtsProvider {
  readonly name = "azure";

  isConfigured(): boolean {
    return Boolean(
      config.tts.apiKey && (config.tts.region || config.tts.apiUrl),
    );
  }

  async listVoices(): Promise<VoiceOption[]> {
    return toVoiceOptions("azure", this.isConfigured());
  }

  async generate(options: SpeechOptions): Promise<SpeechResult> {
    if (!this.isConfigured()) {
      throw new ConfigurationError(
        "Azure TTS is not configured. Set TTS_PROVIDER_API_KEY and TTS_PROVIDER_REGION.",
      );
    }
    const voice = getVoiceDefinition(options.voiceId);
    if (!voice.azureVoice) {
      throw new ValidationError(`Voice ${options.voiceId} is not available on Azure`);
    }

    const endpoint =
      config.tts.apiUrl ??
      `https://${config.tts.region}.tts.speech.microsoft.com/cognitiveservices/v1`;
    const ratePercent = Math.round((Math.min(Math.max(options.speed, 0.5), 2) - 1) * 100);
    const rate = `${ratePercent >= 0 ? "+" : ""}${ratePercent}%`;

    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voice.azureLanguage}">
  <voice name="${voice.azureVoice}">
    <prosody rate="${rate}">${escapeXml(options.text)}</prosody>
  </voice>
</speak>`;

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": config.tts.apiKey!,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": config.tts.outputFormat,
          "User-Agent": "VoiceBridge",
        },
        body: ssml,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw new ProviderError("Azure TTS request failed", String(error));
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new ProviderError(
        `Azure TTS returned HTTP ${response.status}`,
        detail.slice(0, 500),
      );
    }

    const audio = Buffer.from(await response.arrayBuffer());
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
