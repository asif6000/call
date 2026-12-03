import { config } from "../../config";
import { logger } from "../../lib/logger";
import type { RealtimeVoiceProvider, VoiceSession, VoiceSessionHandlers, VoiceSessionOptions } from "./types";
import { OpenAiRealtimeProvider } from "./providers/openaiRealtime";
import { MockVoiceProvider } from "./providers/mock";

let provider: RealtimeVoiceProvider | null = null;

export function getVoiceProvider(): RealtimeVoiceProvider {
  if (provider) return provider;
  if (config.voice.provider === "openai_realtime") {
    provider = new OpenAiRealtimeProvider();
  } else if (config.voice.provider === "mock") {
    provider = new MockVoiceProvider();
  } else {
    provider = new MockVoiceProvider();
    logger.warn(
      { configured: config.voice.provider },
      "Unknown VOICE_PROVIDER; falling back to mock (development only)",
    );
  }
  return provider;
}

export function resetVoiceProviderForTests() {
  provider = null;
}

export function createVoiceSession(
  options: VoiceSessionOptions,
  handlers: VoiceSessionHandlers,
): VoiceSession {
  return getVoiceProvider().createSession(options, handlers);
}

export type { VoiceSessionOptions, VoiceSession } from "./types";
export { buildAgentInstructions, SUMMARY_SYSTEM_PROMPT } from "./instructions";
