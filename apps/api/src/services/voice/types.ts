/** Minimal shape of the `agents` row the voice engine needs. */
export interface AgentVoiceProfile {
  id: string;
  name: string;
  business_name: string | null;
  business_information: string | null;
  system_instructions: string | null;
  greeting: string | null;
  voice: string | null;
  voice_speed: number | string | null;
  conversation_style: string | null;
  max_call_duration: number | null;
  ending_instructions: string | null;
  faqs: { question: string; answer: string }[] | null;
  ai_model: string | null;
  voice_provider: string | null;
  active: boolean;
}

export interface KnowledgeSnippet {
  title: string;
  content: string;
}

export interface VoiceSessionOptions {
  callRequestId: string;
  agent: AgentVoiceProfile;
  knowledge: KnowledgeSnippet[];
  customerNumber: string;
  businessName: string;
  maxDurationSeconds: number;
}

/**
 * A live speech-to-speech conversation with one customer.
 * Implementations own the upstream AI connection; the telephony media bridge
 * feeds customer audio in and streams AI audio out.
 */
export interface VoiceSession {
  readonly callRequestId: string;
  start(): Promise<void>;
  /** Customer audio, base64 G.711 µ-law. */
  pushCustomerAudio(base64Audio: string): void;
  end(reason: string): Promise<void>;
  isClosed(): boolean;
}

export interface VoiceSessionHandlers {
  /** Base64 G.711 µ-law (8kHz) audio produced by the AI, ready for telephony. */
  onAudio: (payload: string) => void;
  /** Finalized assistant utterance (Bangla text). */
  onAgentTranscript: (text: string) => void;
  /** Finalized customer utterance (Bangla text). */
  onCustomerTranscript: (text: string) => void;
  onEnded: (reason: string) => void;
  onError: (error: Error) => void;
}

export interface RealtimeVoiceProvider {
  readonly name: string;
  isConfigured(): boolean;
  status(): { provider: string; configured: boolean; missing: string[] };
  createSession(
    options: VoiceSessionOptions,
    handlers: VoiceSessionHandlers,
  ): VoiceSession;
}
