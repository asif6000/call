import { TERMINAL_CALL_STATUSES, type CallStatus } from "@voicebridge/shared";
import { config } from "../../config";
import { db } from "../../lib/supabase";
import { logger } from "../../lib/logger";
import { NotFoundError } from "../../lib/errors";
import { getTelephonyProviderByName } from "./index";
import type { TelephonyWebhookEvent } from "./types";
import { settleCallWallet } from "../wallet";
import { recordTelephonyUsage } from "../usage";

const STATUS_RANK: Record<CallStatus, number> = {
  queued: 0,
  processing: 1,
  ringing: 2,
  answered: 3,
  completed: 4,
  busy: 4,
  no_answer: 4,
  failed: 4,
  cancelled: 4,
};

function isTerminal(status: CallStatus): boolean {
  return TERMINAL_CALL_STATUSES.has(status);
}

export interface WebhookProcessResult {
  duplicate: boolean;
  ignored: boolean;
  callRequestId: string | null;
  status: CallStatus | null;
}

async function findCallRequest(event: TelephonyWebhookEvent): Promise<any | null> {
  if (event.callRequestId) {
    const { data, error } = await db()
      .from("call_requests")
      .select("*")
      .eq("id", event.callRequestId)
      .maybeSingle();
    if (error) throw error;
    if (data) return data;
  }

  const { data: log, error: logError } = await db()
    .from("call_logs")
    .select("call_request_id")
    .eq("provider_call_id", event.providerCallId)
    .maybeSingle();
  if (logError) throw logError;
  if (!log) return null;

  const { data, error } = await db()
    .from("call_requests")
    .select("*")
    .eq("id", log.call_request_id)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export async function processTelephonyWebhook(
  providerName: string,
  event: TelephonyWebhookEvent,
): Promise<WebhookProcessResult> {
  const provider = getTelephonyProviderByName(providerName);
  if (!provider) {
    throw new NotFoundError("Telephony provider");
  }

  const { error: insertError } = await db().from("provider_webhooks").insert({
    provider: providerName,
    event_id: event.eventId,
    event_type: event.eventType,
    payload: event.raw,
  });

  let alreadyProcessed = false;
  if (insertError) {
    if (insertError.code !== "23505") throw insertError;
    const { data: existing, error: existingError } = await db()
      .from("provider_webhooks")
      .select("id,processed_at")
      .eq("provider", providerName)
      .eq("event_id", event.eventId)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing?.processed_at) {
      return {
        duplicate: true,
        ignored: true,
        callRequestId: event.callRequestId,
        status: event.status,
      };
    }
    alreadyProcessed = true;
  }

  try {
    const call = await findCallRequest(event);
    if (!call) {
      logger.warn(
        {
          provider: providerName,
          eventId: event.eventId,
          providerCallId: event.providerCallId,
        },
        "Telephony webhook for unknown call",
      );
      await markWebhookProcessed(providerName, event.eventId, "Unknown call");
      return {
        duplicate: alreadyProcessed,
        ignored: true,
        callRequestId: null,
        status: event.status,
      };
    }

    const currentStatus = call.status as CallStatus;
    const terminalNow = isTerminal(currentStatus);

    if (terminalNow && currentStatus !== event.status) {
      await db().from("call_events").insert({
        call_request_id: call.id,
        status: event.status,
        detail: `Ignored late provider event (${event.eventType}); call already ${currentStatus}`,
      });
      await markWebhookProcessed(providerName, event.eventId, null);
      return {
        duplicate: alreadyProcessed,
        ignored: true,
        callRequestId: call.id,
        status: currentStatus,
      };
    }

    if (
      !terminalNow &&
      STATUS_RANK[event.status] < STATUS_RANK[currentStatus]
    ) {
      await markWebhookProcessed(providerName, event.eventId, null);
      return {
        duplicate: alreadyProcessed,
        ignored: true,
        callRequestId: call.id,
        status: currentStatus,
      };
    }

    const now = new Date().toISOString();
    const terminal = isTerminal(event.status);
    const completed = event.status === "completed";

    const actualCost = terminal
      ? completed
        ? (event.cost ??
          Math.round(
            ((event.durationSeconds ?? 0) / 60) *
              config.telephony.ratePerMinute *
              100,
          ) / 100)
        : 0
      : null;

    const { data: existingLog, error: logLookupError } = await db()
      .from("call_logs")
      .select("*")
      .eq("call_request_id", call.id)
      .maybeSingle();
    if (logLookupError) throw logLookupError;

    const startedAt = existingLog?.started_at ?? now;
    const answeredAt =
      existingLog?.answered_at ??
      (event.status === "answered" || (completed && (event.durationSeconds ?? 0) > 0)
        ? now
        : null);
    const endedAt = terminal ? (existingLog?.ended_at ?? now) : null;

    const logPatch = {
      call_request_id: call.id,
      provider: providerName,
      provider_call_id: event.providerCallId,
      status: event.status,
      duration_seconds: event.durationSeconds ?? existingLog?.duration_seconds ?? null,
      started_at: startedAt,
      answered_at: answeredAt,
      ended_at: endedAt,
      actual_cost: actualCost ?? existingLog?.actual_cost ?? null,
      failure_reason: terminal && !completed
        ? event.failureReason ?? event.status
        : null,
      provider_payload: event.raw,
    };

    if (existingLog) {
      const { error } = await db()
        .from("call_logs")
        .update(logPatch)
        .eq("id", existingLog.id);
      if (error) throw error;
    } else {
      const { error } = await db().from("call_logs").insert(logPatch);
      if (error) throw error;
    }

    const callPatch: Record<string, unknown> = {
      status: event.status,
      provider: providerName,
      updated_at: now,
    };
    if (terminal) {
      callPatch.actual_cost = actualCost;
    }
    if (terminal && !completed) {
      callPatch.error_message = event.failureReason ?? `Call ${event.status}`;
    }
    const { error: callError } = await db()
      .from("call_requests")
      .update(callPatch)
      .eq("id", call.id);
    if (callError) throw callError;

    await db().from("call_events").insert({
      call_request_id: call.id,
      status: event.status,
      detail: `Provider ${providerName} event: ${event.eventType}`,
    });

    if (terminal) {
      const { data: freshLog, error: freshError } = await db()
        .from("call_logs")
        .select("charged")
        .eq("call_request_id", call.id)
        .single();
      if (freshError) throw freshError;

      if (!freshLog.charged) {
        try {
          await settleCallWallet({
            userId: call.user_id,
            callRequestId: call.id,
            heldAmount: Number(call.held_amount ?? 0),
            actualCost: completed ? Number(actualCost ?? 0) : 0,
            outcome: completed ? "completed" : "failed",
            description: completed
              ? `Call charge (${event.durationSeconds ?? 0}s)`
              : `Call ${event.status} - reserve released`,
          });
          await db()
            .from("call_logs")
            .update({ charged: true })
            .eq("call_request_id", call.id);
          await recordTelephonyUsage({
            userId: call.user_id,
            callRequestId: call.id,
            campaignId: call.campaign_id ?? null,
            provider: providerName,
            durationSeconds: event.durationSeconds,
            providerCost: event.cost,
            currency: event.currency,
            idempotencyKey: `telephony:${event.providerCallId}:${event.eventId}`,
          });
        } catch (settleError) {
          logger.error(
            { err: settleError, callRequestId: call.id },
            "Wallet settlement failed; webhook will be retried",
          );
          throw settleError;
        }
      }
    }

    await markWebhookProcessed(providerName, event.eventId, null);

    return {
      duplicate: alreadyProcessed,
      ignored: false,
      callRequestId: call.id,
      status: event.status,
    };
  } catch (error) {
    await db()
      .from("provider_webhooks")
      .update({
        error_message: String((error as Error)?.message ?? error).slice(0, 1000),
      })
      .eq("provider", providerName)
      .eq("event_id", event.eventId);
    throw error;
  }
}

async function markWebhookProcessed(
  provider: string,
  eventId: string,
  errorMessage: string | null,
): Promise<void> {
  const { error } = await db()
    .from("provider_webhooks")
    .update({
      processed_at: new Date().toISOString(),
      error_message: errorMessage,
    })
    .eq("provider", provider)
    .eq("event_id", eventId);
  if (error) throw error;
}
