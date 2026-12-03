import { config } from "../../../config";
import { buildAgentInstructions } from "../instructions";
import type {
  RealtimeVoiceProvider,
  VoiceSession,
  VoiceSessionHandlers,
  VoiceSessionOptions,
} from "../types";

/**
 * Mock speech-to-speech session for development and automated tests.
 * It produces silent audio (so the media bridge path is exercised) and emits a
 * small scripted exchange instead of calling any upstream AI. It must never be
 * used in production — `assertProductionSafety` rejects mock providers.
 */
export class MockVoiceSession implements VoiceSession {
  readonly callRequestId: string;
  private closed = false;
  private scriptedTurns = 0;

  constructor(
    private readonly options: VoiceSessionOptions,
    private readonly handlers: VoiceSessionHandlers,
  ) {
    this.callRequestId = options.callRequestId;
  }

  start(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.options.maxDurationSeconds > 0) {
      setTimeout(() => void this.end("max_duration_reached"), this.options.maxDurationSeconds * 1000);
    }
    // Emit one greeting turn so the bridge has audio to forward.
    setImmediate(() => {
      if (!this.closed) {
        this.handlers.onAgentTranscript(
          this.options.agent.greeting || "আসসালামু আলাইকুম। আমি একটি AI সহকারী।",
        );
        this.handlers.onAudio(Buffer.alloc(80).toString("base64"));
      }
    });
    return Promise.resolve();
  }

  pushCustomerAudio(base64Audio: string) {
    if (this.closed || !base64Audio || this.scriptedTurns >= 3) return;
    this.scriptedTurns += 1;
    setImmediate(() => {
      if (this.closed) return;
      this.handlers.onCustomerTranscript(`(মক) কাস্টমার উক্তি #${this.scriptedTurns}`);
      this.handlers.onAgentTranscript("(মক) AI উত্তর। আর কিছু জানতে চান?");
      // 80 bytes of silence: 10ms of µ-law @8kHz.
      this.handlers.onAudio(Buffer.alloc(80).toString("base64"));
    });
  }

  async end(reason: string): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.handlers.onEnded(reason);
  }

  isClosed() {
    return this.closed;
  }
}

export class MockVoiceProvider implements RealtimeVoiceProvider {
  readonly name = "mock";

  isConfigured(): boolean {
    return !config.isProduction;
  }

  status() {
    return {
      provider: this.name,
      configured: !config.isProduction,
      missing: config.isProduction ? ["VOICE_PROVIDER=openai_realtime"] : [],
    };
  }

  createSession(options: VoiceSessionOptions, handlers: VoiceSessionHandlers): VoiceSession {
    return new MockVoiceSession(options, handlers);
  }
}
