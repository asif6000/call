import { db } from "../../lib/supabase";
import { logger } from "../../lib/logger";
import { config } from "../../config";
import { createVoiceSession, getVoiceProvider } from "./index";
import { summarizeTranscript, type CallSummary } from "./summarizer";
import { recordUsage } from "../usage";
import type { AgentVoiceProfile, KnowledgeSnippet } from "./types";

interface ActiveSession {
  callRequestId: string;
  userId: string;
  campaignId: string | null;
  agent: AgentVoiceProfile;
  businessName: string;
  customerNumber: string;
  startedAt: number;
  maxDurationSeconds: number;
  session: ReturnType<typeof createVoiceSession>;
  transcript: { role: "agent" | "customer"; content: string; timestampMs: number }[];
  onAudio: ((payload: string) => void) | null;
  finalized: boolean;
}

const activeSessions = new Map<string, ActiveSession>();

export function getActiveSession(callRequestId: string): ActiveSession | undefined {
  return activeSessions.get(callRequestId);
}

export function activeSessionCount(): number {
  return activeSessions.size;
}

/** Callback set by the media bridge to stream AI audio to the telephony leg. */
export function attachAudioSink(callRequestId: string, onAudio: (payload: string) => void) {
  const session = activeSessions.get(callRequestId);
  if (session) session.onAudio = onAudio;
}

export async function startRealtimeSession(input: {
  callRequestId: string;
  userId: string;
  campaignId: string | null;
  customerNumber: string;
}): Promise<void> {
  if (activeSessions.has(input.callRequestId)) {
    logger.warn({ callRequestId: input.callRequestId }, "Realtime session already active");
    return;
  }
  if (!getVoiceProvider().isConfigured()) {
    throw new Error("Realtime voice provider is not configured");
  }

  const { data: call, error: callError } = await db()
    .from("call_requests")
    .select("id, user_id, agent_id, campaign_id, recipient_number")
    .eq("id", input.callRequestId)
    .maybeSingle();
  if (callError) throw callError;
  if (!call) throw new Error(`Call request ${input.callRequestId} not found`);
  if (!call.agent_id) throw new Error("Call has no AI agent configured");

  const { data: agent, error: agentError } = await db()
    .from("agents")
    .select("*")
    .eq("id", call.agent_id)
    .maybeSingle();
  if (agentError) throw agentError;
  if (!agent || !agent.active) throw new Error("AI agent is missing or inactive");

  const { data: knowledge, error: knowledgeError } = await db()
    .from("knowledge_base")
    .select("title, content")
    .eq("active", true)
    .or(`agent_id.is.null,agent_id.eq.${agent.id}`)
    .eq("user_id", call.user_id)
    .limit(20);
  if (knowledgeError) throw knowledgeError;

  const settings = await loadBusinessName(call.user_id);
  const maxDurationSeconds = Number(agent.max_call_duration) || 300;

  const active: ActiveSession = {
    callRequestId: call.id,
    userId: call.user_id,
    campaignId: call.campaign_id ?? input.campaignId ?? null,
    agent,
    businessName: settings,
    customerNumber: input.customerNumber || call.recipient_number,
    startedAt: Date.now(),
    maxDurationSeconds,
    session: null as unknown as ReturnType<typeof createVoiceSession>,
    transcript: [],
    onAudio: null,
    finalized: false,
  };
  activeSessions.set(call.id, active);

  active.session = createVoiceSession(
    {
      callRequestId: call.id,
      agent: agent as AgentVoiceProfile,
      knowledge: (knowledge ?? []) as KnowledgeSnippet[],
      customerNumber: active.customerNumber,
      businessName: settings,
      maxDurationSeconds,
    },
    {
      onAudio: (payload) => active.onAudio?.(payload),
      onAgentTranscript: (text) => {
        if (text.trim()) {
          active.transcript.push({ role: "agent", content: text, timestampMs: Date.now() - active.startedAt });
        }
      },
      onCustomerTranscript: (text) => {
        if (text.trim()) {
          active.transcript.push({ role: "customer", content: text, timestampMs: Date.now() - active.startedAt });
        }
      },
      onEnded: (reason) => {
        void finalizeSession(call.id, reason);
      },
      onError: (error) => {
        logger.error(
          { err: error, callRequestId: call.id },
          "Realtime voice session error",
        );
        void finalizeSession(call.id, "provider_error");
      },
    },
  );

  await active.session.start();
  logger.info(
    { callRequestId: call.id, provider: getVoiceProvider().name },
    "Realtime voice session started",
  );
}

export async function endRealtimeSession(callRequestId: string, reason: string): Promise<void> {
  const active = activeSessions.get(callRequestId);
  if (!active) return;
  await active.session.end(reason);
  await finalizeSession(callRequestId, reason);
}

async function finalizeSession(callRequestId: string, reason: string): Promise<void> {
  const active = activeSessions.get(callRequestId);
  if (!active || active.finalized) return;
  active.finalized = true;
  activeSessions.delete(callRequestId);

  const durationSeconds = Math.round((Date.now() - active.startedAt) / 1000);
  const now = new Date().toISOString();

  try {
    // Persist transcript turns.
    if (active.transcript.length > 0) {
      await db().from("call_transcripts").insert(
        active.transcript.map((turn) => ({
          call_request_id: callRequestId,
          role: turn.role,
          content: turn.content,
          timestamp_ms: turn.timestampMs,
        })),
      );
    }

    // Close out the call record.
    await db()
      .from("call_requests")
      .update({ status: "completed", updated_at: now, conversation_mode: "realtime" })
      .eq("id", callRequestId)
      .in("status", ["answered", "ringing", "processing", "queued"]);
    await db()
      .from("call_logs")
      .update({
        status: "completed",
        duration_seconds: durationSeconds,
        ended_at: now,
        charged: true,
      })
      .eq("call_request_id", callRequestId);

    // AI voice usage: actual session seconds at the configured rate (0 unless set).
    await recordUsage({
      userId: active.userId,
      callRequestId,
      campaignId: active.campaignId,
      usageType: "ai_voice",
      provider: getVoiceProvider().name,
      quantity: durationSeconds,
      unit: "seconds",
      ratePerUnit: config.voice.aiVoiceRatePerMinute / 60,
      source: "configured_rate",
      idempotencyKey: `ai_voice:${callRequestId}`,
      metadata: { ended_reason: reason },
    });

    // Post-call Bangla summary + outcome extraction.
    const summary = await summarizeTranscript(
      active.transcript.map((t) => ({ role: t.role, content: t.content })),
    );
    if (summary) {
      await applySummary(callRequestId, summary);
    }
  } catch (error) {
    logger.error({ err: error, callRequestId }, "Failed to finalize realtime session");
  }

  logger.info(
    { callRequestId, reason, durationSeconds, turns: active.transcript.length },
    "Realtime voice session finalized",
  );
}

async function applySummary(callRequestId: string, summary: CallSummary) {
  await db()
    .from("call_requests")
    .update({
      summary: summary.summary,
      outcome: summary.outcome,
      interest: summary.interest || null,
    })
    .eq("id", callRequestId);
  if (summary.follow_up || summary.unresolved.length > 0) {
    const detail = [
      summary.follow_up ? `ফলো-আপ: ${summary.follow_up}` : "",
      summary.unresolved.length
        ? `অমীমাংসিত: ${summary.unresolved.join("; ")}`
        : "",
    ]
      .filter(Boolean)
      .join(" | ");
    await db()
      .from("call_events")
      .insert({ call_request_id: callRequestId, status: "summary", detail });
  }
}

async function loadBusinessName(userId: string): Promise<string> {
  const { data } = await db()
    .from("system_settings")
    .select("setting_key, setting_value")
    .in("setting_key", ["business_name"]);
  const value = data?.find((row: any) => row.setting_key === "business_name")?.setting_value;
  return value || "আমাদের ব্যবসা";
}
