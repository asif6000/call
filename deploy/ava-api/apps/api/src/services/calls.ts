import {
  CALL_STATUSES,
  estimateCostCents,
  estimateSpeech,
  normalizeBdPhone,
  type CallStatus,
  type SupportedLanguage,
} from "@voicebridge/shared";
import { config } from "../config";
import { db } from "../lib/supabase";
import {
  AppError,
  ConfigurationError,
  InsufficientBalanceError,
  NotFoundError,
  ValidationError,
} from "../lib/errors";
import { getVoiceDefinition, getDefaultVoiceId } from "./tts/voices";
import { getConsentState } from "./consent";
import { getVoiceDefaults } from "./settings";
import { logger } from "../lib/logger";
import { getWallet, settleCallWallet } from "./wallet";
import { enqueueCall } from "../queues/callQueue";
import { getTelephonyProvider } from "./telephony";
import { getTtsProvider } from "./tts";

export interface CreateCallRequestInput {
  userId: string;
  recipientNumber: string;
  message: string;
  language: SupportedLanguage;
  voiceId: string;
  speed: number;
  smsCommandId?: string | null;
  requestedVia: "dashboard" | "sms";
  idempotencyKey: string;
  consentSource: string;
  /** Realtime calls skip pre-recorded audio and use the live AI voice engine. */
  conversationMode?: "scripted_audio" | "realtime";
  agentId?: string | null;
  campaignId?: string | null;
  contactId?: string | null;
}

export interface CreateCallResult {
  call: any;
  duplicate: boolean;
  estimate: {
    speechSeconds: number;
    totalSeconds: number;
    estimatedCost: number;
    ratePerMinute: number;
    currency: string;
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ConfigurationError(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function ensureProvidersConfigured(conversationMode?: "scripted_audio" | "realtime"): void {
  if (conversationMode !== "realtime") {
    const tts = getTtsProvider();
    if (!tts.isConfigured()) {
      throw new ConfigurationError(
        "Text-to-speech provider is not configured. Calls cannot be placed until TTS is configured.",
      );
    }
  }
  const telephony = getTelephonyProvider();
  if (!telephony.isConfigured()) {
    throw new ConfigurationError(
      "Telephony provider is not configured. No real call can be placed until an authorized provider is configured.",
    );
  }
}

export async function createCallRequest(
  input: CreateCallRequestInput,
): Promise<CreateCallResult> {
  ensureProvidersConfigured(input.conversationMode);

  const phone = normalizeBdPhone(input.recipientNumber);
  if (!phone.ok) throw new ValidationError(phone.reason);

  const language: SupportedLanguage = input.language === "en" ? "en" : "bn";
  const message = input.message?.trim();
  if (!message) throw new ValidationError("Voice message is required");

  const settings = await getVoiceDefaults();
  if (Array.from(message).length > settings.maxChars) {
    throw new ValidationError(
      `Message exceeds the maximum of ${settings.maxChars} characters`,
    );
  }

  const voiceId = input.voiceId || getDefaultVoiceId(language);
  getVoiceDefinition(voiceId);
  const speed = Math.min(Math.max(input.speed || 1, 0.5), 2);

  if (!input.idempotencyKey || input.idempotencyKey.length < 8) {
    throw new ValidationError("A valid idempotency key is required");
  }

  const consent = await getConsentState(input.userId, phone.e164);
  if (!consent.granted) {
    throw new AppError(
      403,
      consent.blocked ? "RECIPIENT_BLOCKED" : "CONSENT_REQUIRED",
      consent.reason,
    );
  }

  const estimate = estimateSpeech(
    message,
    language,
    settings.charsPerSecond,
    speed,
  );
  const estimatedCost =
    estimateCostCents(estimate.totalSeconds, config.telephony.ratePerMinute) / 100;

  const wallet = await getWallet(input.userId);
  const minimum = config.rateLimit.minWalletBalance;
  if (wallet.balance < estimatedCost + minimum) {
    throw new InsufficientBalanceError(
      `Insufficient wallet balance. Estimated call cost is ${estimatedCost.toFixed(
        2,
      )} ${wallet.currency}.`,
    );
  }

  const { data: existing, error: existingError } = await db()
    .from("call_requests")
    .select("*")
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    return {
      call: existing,
      duplicate: true,
      estimate: {
        ...estimate,
        estimatedCost,
        ratePerMinute: config.telephony.ratePerMinute,
        currency: wallet.currency,
      },
    };
  }

  const { data, error } = await db().rpc("create_call_request_atomic", {
    p_user_id: input.userId,
    p_sms_command_id: input.smsCommandId ?? null,
    p_recipient_number: phone.e164,
    p_message: message,
    p_language: language,
    p_voice_id: voiceId,
    p_voice_speed: speed,
    p_requested_via: input.requestedVia,
    p_consent_source: input.consentSource,
    p_estimated_seconds: estimate.totalSeconds,
    p_estimated_cost: estimatedCost,
    p_held_amount: estimatedCost,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) {
    if (String(error.message ?? "").includes("INSUFFICIENT_BALANCE")) {
      throw new InsufficientBalanceError();
    }
    if (error.code === "23505") {
      const { data: duplicate } = await db()
        .from("call_requests")
        .select("*")
        .eq("idempotency_key", input.idempotencyKey)
        .maybeSingle();
      if (duplicate) {
        return {
          call: duplicate,
          duplicate: true,
          estimate: {
            ...estimate,
            estimatedCost,
            ratePerMinute: config.telephony.ratePerMinute,
            currency: wallet.currency,
          },
        };
      }
    }
    throw error;
  }

  const call = data as any;

  // Attach AVA metadata (realtime mode, agent/campaign/contact links).
  if (input.conversationMode || input.agentId || input.campaignId || input.contactId) {
    const { data: patched, error: patchError } = await db()
      .from("call_requests")
      .update({
        ...(input.conversationMode ? { conversation_mode: input.conversationMode } : {}),
        ...(input.agentId ? { agent_id: input.agentId } : {}),
        ...(input.campaignId ? { campaign_id: input.campaignId } : {}),
        ...(input.contactId ? { contact_id: input.contactId } : {}),
      })
      .eq("id", call.id)
      .select("*")
      .single();
    if (patchError) throw patchError;
    Object.assign(call, patched);
  }

  try {
    await withTimeout(
      enqueueCall(call.id),
      15_000,
      "Call queue did not respond within 15 seconds",
    );
  } catch (queueError) {
    await db()
      .from("call_requests")
      .update({
        status: "failed",
        error_message: "Failed to enqueue call for processing",
      })
      .eq("id", call.id);
    await settleCallWallet({
      userId: call.user_id,
      callRequestId: call.id,
      heldAmount: Number(call.held_amount ?? 0),
      actualCost: 0,
      outcome: "failed",
      description: "Queue failure - reserve released",
    });
    await db()
      .from("call_logs")
      .upsert(
        {
          call_request_id: call.id,
          status: "failed",
          failure_reason: "Failed to enqueue call for processing",
          ended_at: new Date().toISOString(),
          charged: true,
        },
        { onConflict: "call_request_id" },
      );
    throw new ConfigurationError(
      "Call queue is unavailable. The call was not placed and the wallet reserve was released.",
      String(queueError),
    );
  }

  await db()
    .from("contacts")
    .update({ last_called_at: new Date().toISOString() })
    .eq("user_id", input.userId)
    .eq("phone_number", phone.e164);

  return {
    call,
    duplicate: false,
    estimate: {
      ...estimate,
      estimatedCost,
      ratePerMinute: config.telephony.ratePerMinute,
      currency: wallet.currency,
    },
  };
}

export async function getCall(
  callId: string,
  ownershipUserId: string | null,
): Promise<any> {
  let query = db().from("call_requests").select("*").eq("id", callId);
  if (ownershipUserId) query = query.eq("user_id", ownershipUserId);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  if (!data) throw new NotFoundError("Call");
  return data;
}

export async function getCallDetails(
  callId: string,
  ownershipUserId: string | null,
): Promise<any> {
  const call = await getCall(callId, ownershipUserId);

  const [{ data: log }, { data: events }, { data: audio }, { data: sms }, { data: transcripts }, { data: recording }] =
    await Promise.all([
      db().from("call_logs").select("*").eq("call_request_id", call.id).maybeSingle(),
      db()
        .from("call_events")
        .select("*")
        .eq("call_request_id", call.id)
        .order("created_at", { ascending: true }),
      db()
        .from("generated_audio")
        .select("id,storage_path,duration_seconds,mime_type,size_bytes,provider,voice_id,created_at")
        .eq("call_request_id", call.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      call.sms_command_id
        ? db().from("sms_commands").select("*").eq("id", call.sms_command_id).maybeSingle()
        : Promise.resolve({ data: null }),
      db()
        .from("call_transcripts")
        .select("id,role,content,timestamp_ms,created_at")
        .eq("call_request_id", call.id)
        .order("created_at", { ascending: true }),
      db()
        .from("call_recordings")
        .select("id,storage_path,mime_type,size_bytes,disclosed,created_at")
        .eq("call_request_id", call.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  return {
    ...call,
    log: log ?? null,
    events: events ?? [],
    audio: audio ?? null,
    sms: sms ?? null,
    transcripts: transcripts ?? [],
    recording: recording ?? null,
  };
}

/** Non-terminal (live) calls for the Live Calls monitor page. */
export async function listLiveCalls(
  ownershipUserId: string | null,
): Promise<any[]> {
  let query = db()
    .from("call_requests")
    .select(
      "id,recipient_number,status,created_at,updated_at,campaign_id,agent_id,conversation_mode,call_logs(provider_call_id,status,started_at)",
    )
    .in("status", ["queued", "processing", "ringing", "answered"])
    .order("created_at", { ascending: false })
    .limit(100);
  if (ownershipUserId) query = query.eq("user_id", ownershipUserId);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export interface ListCallsFilters {
  status?: string;
  from?: string;
  to?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export async function listCalls(
  ownershipUserId: string | null,
  filters: ListCallsFilters,
): Promise<{ items: any[]; total: number; page: number; pageSize: number }> {
  const from = (filters.page - 1) * filters.pageSize;
  const to = from + filters.pageSize - 1;

  let query = db()
    .from("call_requests")
    .select("*, call_logs(duration_seconds,actual_cost,provider_call_id,status)", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (ownershipUserId) query = query.eq("user_id", ownershipUserId);
  if (filters.status && CALL_STATUSES.includes(filters.status as CallStatus)) {
    query = query.eq("status", filters.status);
  }
  if (filters.from) query = query.gte("created_at", filters.from);
  if (filters.to) query = query.lte("created_at", filters.to);
  if (filters.search) {
    const term = filters.search.replace(/[%_]/g, "").slice(0, 50);
    query = query.or(`recipient_number.ilike.%${term}%,message.ilike.%${term}%`);
  }

  const { data, error, count } = await query;
  if (error) throw error;

  return {
    items: data ?? [],
    total: count ?? 0,
    page: filters.page,
    pageSize: filters.pageSize,
  };
}

export async function cancelCall(
  callId: string,
  ownershipUserId: string | null,
): Promise<any> {
  const call = await getCall(callId, ownershipUserId);
  if (["completed", "busy", "no_answer", "failed", "cancelled"].includes(call.status)) {
    throw new AppError(409, "CALL_NOT_CANCELLABLE", `Call is already ${call.status}`);
  }

  const { data: log } = await db()
    .from("call_logs")
    .select("*")
    .eq("call_request_id", call.id)
    .maybeSingle();

  const now = new Date().toISOString();
  const { data: updated, error } = await db()
    .from("call_requests")
    .update({ status: "cancelled", error_message: "Cancelled by administrator" })
    .eq("id", call.id)
    .in("status", ["queued", "processing", "ringing", "answered"])
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!updated) {
    const fresh = await getCall(callId, ownershipUserId);
    throw new AppError(409, "CALL_NOT_CANCELLABLE", `Call is already ${fresh.status}`);
  }

  if (log?.provider_call_id) {
    const provider = getTelephonyProvider();
    if (provider.isConfigured()) {
      try {
        await provider.terminateCall(log.provider_call_id);
      } catch (terminateError) {
        logger.error(
          { err: terminateError, callRequestId: call.id },
          "Failed to terminate provider call during cancellation",
        );
      }
    }
  }

  await db()
    .from("call_logs")
    .upsert(
      {
        call_request_id: call.id,
        provider: call.provider,
        provider_call_id: log?.provider_call_id ?? null,
        status: "cancelled",
        started_at: log?.started_at ?? now,
        ended_at: now,
        failure_reason: "Cancelled by administrator",
        charged: true,
      },
      { onConflict: "call_request_id" },
    );

  await settleCallWallet({
    userId: call.user_id,
    callRequestId: call.id,
    heldAmount: Number(call.held_amount ?? 0),
    actualCost: 0,
    outcome: "failed",
    description: "Call cancelled - reserve released",
  });

  await db().from("call_events").insert({
    call_request_id: call.id,
    status: "cancelled",
    detail: "Call cancelled by administrator; reserve released",
  });

  return updated;
}
