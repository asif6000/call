import { db } from "../lib/supabase";
import { config } from "../config";
import { logger } from "../lib/logger";

export type UsageType =
  | "telephony"
  | "ai_voice"
  | "transcription"
  | "recording_storage"
  | "llm";

export interface RecordUsageInput {
  userId: string;
  callRequestId?: string | null;
  campaignId?: string | null;
  usageType: UsageType;
  provider: string;
  quantity: number;
  unit: string;
  /** Cost per unit. A rate of 0 means "no rate configured" — never invent a price. */
  ratePerUnit: number;
  currency?: string;
  source?: "provider_record" | "configured_rate";
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

/**
 * Append a usage record. A rate of 0 means "no rate configured" — never invent a price.
 */
export async function recordUsage(input: RecordUsageInput): Promise<void> {
  const quantity = Number.isFinite(input.quantity) ? Math.max(0, input.quantity) : 0;
  const rate = Number.isFinite(input.ratePerUnit) ? Math.max(0, input.ratePerUnit) : 0;
  const amount = Number((quantity * rate).toFixed(6));

  const { error } = await db().from("usage_logs").insert({
    user_id: input.userId,
    call_request_id: input.callRequestId ?? null,
    campaign_id: input.campaignId ?? null,
    usage_type: input.usageType,
    provider: input.provider,
    quantity,
    unit: input.unit,
    rate_per_unit: rate,
    amount,
    currency: input.currency ?? config.telephony.currency,
    source: input.source ?? "configured_rate",
    metadata: input.metadata ?? null,
    idempotency_key: input.idempotencyKey,
  });
  if (error) {
    // Duplicate idempotency keys are normal on retries; anything else is a problem.
    if (error.code !== "23505") {
      logger.error({ err: error, usageType: input.usageType }, "Failed to record usage");
    }
  }
}

/** Telephony usage for one call, in minutes, at the configured per-minute rate. */
export async function recordTelephonyUsage(input: {
  userId: string;
  callRequestId: string;
  campaignId?: string | null;
  provider: string;
  durationSeconds: number | null;
  providerCost?: number | null;
  currency?: string | null;
  idempotencyKey: string;
}): Promise<void> {
  const seconds = input.durationSeconds ?? 0;
  if (seconds <= 0 && input.providerCost == null) return;
  await recordUsage({
    userId: input.userId,
    callRequestId: input.callRequestId,
    campaignId: input.campaignId ?? null,
    usageType: "telephony",
    provider: input.provider,
    quantity: input.providerCost != null ? 1 : seconds / 60,
    unit: input.providerCost != null ? "call" : "minutes",
    ratePerUnit: input.providerCost ?? config.telephony.ratePerMinute,
    source: input.providerCost != null ? "provider_record" : "configured_rate",
    currency: input.currency ?? config.telephony.currency,
    idempotencyKey: input.idempotencyKey,
  });
}
