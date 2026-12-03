import WebSocket from "ws";
import { config } from "../../../config";
import { logger } from "../../../lib/logger";
import { buildAgentInstructions } from "../instructions";
import type {
  RealtimeVoiceProvider,
  VoiceSession,
  VoiceSessionHandlers,
  VoiceSessionOptions,
} from "../types";

const DEFAULT_MODEL = "gpt-4o-realtime-preview";
const DEFAULT_VOICE = "shimmer";
const REALTIME_BETA = "realtime=v1";

/**
 * OpenAI Realtime API speech-to-speech session.
 *
 * Audio format is G.711 µ-law @ 8kHz in both directions, which is exactly what
 * telephony media streams (e.g. Twilio `<Connect><Stream>`) deliver, so no
 * resampling is required. Server-side VAD handles turn detection and customer
 * interruption; the AI buffer is cleared on interruption by the upstream model.
 */
export class OpenAiRealtimeSession implements VoiceSession {
  readonly callRequestId: string;
  private ws: WebSocket | null = null;
  private closed = false;
  private readonly instructions: string;
  private readonly voice: string;
  private readonly model: string;
  private readonly maxDurationSeconds: number;
  private maxDurationTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly options: VoiceSessionOptions,
    private readonly handlers: VoiceSessionHandlers,
  ) {
    this.callRequestId = options.callRequestId;
    this.instructions = buildAgentInstructions({
      agent: options.agent,
      knowledge: options.knowledge,
      businessName: options.businessName,
      customerNumber: options.customerNumber,
    });
    this.voice = options.agent.voice || DEFAULT_VOICE;
    this.model = options.agent.ai_model || config.voice.openaiRealtimeModel || DEFAULT_MODEL;
    this.maxDurationSeconds = options.maxDurationSeconds;
  }

  start(): Promise<void> {
    if (this.closed) return Promise.resolve();
    const apiKey = config.voice.openaiApiKey;
    const host = config.voice.openaiBaseUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const url = `wss://${host}/v1/realtime?model=${encodeURIComponent(this.model)}`;

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "OpenAI-Beta": REALTIME_BETA,
        },
        handshakeTimeout: 15_000,
      });
      this.ws = ws;

      ws.on("open", () => {
        this.sendSessionUpdate();
        if (this.maxDurationSeconds > 0) {
          this.maxDurationTimer = setTimeout(() => {
            void this.end("max_duration_reached");
          }, this.maxDurationSeconds * 1000);
          this.maxDurationTimer.unref?.();
        }
        resolve();
      });

      ws.on("message", (raw) => {
        try {
          this.handleMessage(JSON.parse(raw.toString()));
        } catch (error) {
          logger.debug(
            { err: error, callRequestId: this.callRequestId },
            "Ignoring malformed realtime event",
          );
        }
      });

      ws.on("error", (error) => {
        if (!this.closed) this.handlers.onError(error);
      });

      ws.on("close", () => {
        if (!this.closed) {
          this.closed = true;
          this.clearTimer();
          this.handlers.onEnded("upstream_closed");
        }
      });
    });
  }

  private sendSessionUpdate() {
    this.send({
      type: "session.update",
      session: {
        instructions: this.instructions,
        voice: this.voice,
        input_audio_format: "g711_ulaw",
        output_audio_format: "g711_ulaw",
        temperature: 0.7,
        turn_detection: {
          type: "server_vad",
          // Pause-friendly thresholds for Bangla speech.
          threshold: 0.6,
          prefix_padding_ms: 300,
          silence_duration_ms: 700,
          create_response: true,
          interrupt_response: true,
        },
        input_audio_transcription: {
          model: config.voice.transcriptionModel || "gpt-4o-transcribe",
          language: "bn",
        },
      },
    });
  }

  private handleMessage(event: any) {
    switch (event?.type) {
      case "response.audio.delta":
        if (event.delta) this.handlers.onAudio(event.delta);
        break;
      case "response.audio_transcript.done":
        if (event.transcript) this.handlers.onAgentTranscript(event.transcript);
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (event.transcript) this.handlers.onCustomerTranscript(event.transcript);
        break;
      case "error": {
        const message = event?.error?.message ?? "OpenAI Realtime error";
        const code = event?.error?.code;
        // Talking over an in-flight response is normal during interruptions.
        if (code === "conversation_already_has_active_response") {
          logger.debug({ callRequestId: this.callRequestId, message }, "Non-fatal realtime error");
        } else {
          this.handlers.onError(new Error(message));
        }
        break;
      }
      default:
        break;
    }
  }

  pushCustomerAudio(base64Audio: string) {
    if (this.closed || !base64Audio) return;
    this.send({ type: "input_audio_buffer.append", audio: base64Audio });
  }

  end(reason: string): Promise<void> {
    if (this.closed) return Promise.resolve();
    this.closed = true;
    this.clearTimer();

    return new Promise((resolve) => {
      const finish = () => {
        try {
          this.ws?.close();
        } catch {
          // already closed
        }
        this.ws = null;
        if (reason !== "upstream_closed") {
          this.handlers.onEnded(reason);
        }
        resolve();
      };
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        finish();
        return;
      }
      // Let queued assistant audio stream out briefly before closing.
      const timeout = setTimeout(finish, 2_000);
      timeout.unref?.();
      ws.once("close", () => {
        clearTimeout(timeout);
        finish();
      });
    });
  }

  isClosed() {
    return this.closed || this.ws === null;
  }

  private clearTimer() {
    if (this.maxDurationTimer) clearTimeout(this.maxDurationTimer);
  }

  private send(payload: Record<string, unknown>) {
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
}

export class OpenAiRealtimeProvider implements RealtimeVoiceProvider {
  readonly name = "openai_realtime";

  isConfigured(): boolean {
    return Boolean(config.voice.openaiApiKey);
  }

  status() {
    const missing: string[] = [];
    if (!config.voice.openaiApiKey) missing.push("OPENAI_API_KEY");
    return { provider: this.name, configured: missing.length === 0, missing };
  }

  createSession(options: VoiceSessionOptions, handlers: VoiceSessionHandlers): VoiceSession {
    return new OpenAiRealtimeSession(options, handlers);
  }
}
