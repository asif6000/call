import { db } from "../../lib/supabase";
import { logger } from "../../lib/logger";
import { config } from "../../config";
import { getConsentState } from "../consent";
import { createCallRequest } from "../calls";
import { getVoiceProvider } from "../voice";
import type { AgentVoiceProfile } from "../voice/types";

const NON_TERMINAL_CALL_STATUSES = ["queued", "processing", "ringing", "answered"];
const BUSINESS_TIMEZONE = "Asia/Dhaka";

export interface CampaignTickResult {
  promotedToRunning: string[];
  dispatched: number;
  retriableLinksReset: number;
  completedCampaigns: string[];
  skippedCampaigns: { campaignId: string; reason: string }[];
}

/** Current "HH:MM" in the business timezone (Bangladesh). */
export function currentBusinessTime(date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return formatter.format(date);
}

/** True when `time` ("HH:MM") falls inside the inclusive [start, end] window. */
export function isWithinCallingWindow(time: string, start: string, end: string): boolean {
  const toMinutes = (value: string) => {
    const [h, m] = value.split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const t = toMinutes(time);
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (Number.isNaN(t)) return false;
  if (s <= e) return t >= s && t <= e;
  // Window crossing midnight (e.g. 20:00 -> 02:00).
  return t >= s || t <= e;
}

/** Exponential backoff before the next attempt: attempts^2 minutes, capped at 30. */
export function backoffSeconds(attempts: number): number {
  return Math.min(attempts * attempts * 60, 30 * 60);
}

function isTerminalCallStatus(status: string): boolean {
  return ["completed", "busy", "no_answer", "failed", "cancelled"].includes(status);
}

/**
 * One dispatch pass over all active campaigns.
 * Called by the BullMQ repeatable `campaign-tick` job (and in tests directly).
 */
export async function runCampaignTick(now = new Date()): Promise<CampaignTickResult> {
  const result: CampaignTickResult = {
    promotedToRunning: [],
    dispatched: 0,
    retriableLinksReset: 0,
    completedCampaigns: [],
    skippedCampaigns: [],
  };

  // 1. Promote scheduled campaigns whose start time has arrived.
  const { data: scheduled, error: scheduledError } = await db()
    .from("campaigns")
    .select("id")
    .eq("status", "scheduled")
    .lte("scheduled_at", now.toISOString());
  if (scheduledError) throw scheduledError;
  for (const campaign of scheduled ?? []) {
    const { error } = await db()
      .from("campaigns")
      .update({ status: "running", started_at: new Date().toISOString() })
      .eq("id", campaign.id)
      .eq("status", "scheduled");
    if (!error) result.promotedToRunning.push(campaign.id);
  }

  // 2. Load running campaigns.
  const { data: campaigns, error: campaignsError } = await db()
    .from("campaigns")
    .select("*")
    .eq("status", "running");
  if (campaignsError) throw campaignsError;

  for (const campaign of campaigns ?? []) {
    try {
      await dispatchCampaign(campaign, result, now);
    } catch (error) {
      logger.error(
        { err: error, campaignId: campaign.id },
        "Campaign dispatch failed for campaign",
      );
      result.skippedCampaigns.push({
        campaignId: campaign.id,
        reason: String((error as Error)?.message ?? error),
      });
    }
  }

  return result;
}

async function dispatchCampaign(
  campaign: any,
  result: CampaignTickResult,
  now: Date,
): Promise<void> {
  // Calling-hours window (Bangladesh time).
  const windowStart = campaign.allowed_hours?.start ?? "09:00";
  const windowEnd = campaign.allowed_hours?.end ?? "21:00";
  if (!isWithinCallingWindow(currentBusinessTime(now), windowStart, windowEnd)) {
    result.skippedCampaigns.push({ campaignId: campaign.id, reason: "outside_calling_hours" });
    return;
  }

  // The agent must still exist and be active.
  let agent: AgentVoiceProfile | null = null;
  if (campaign.agent_id) {
    const { data } = await db()
      .from("agents")
      .select("*")
      .eq("id", campaign.agent_id)
      .maybeSingle();
    agent = (data as AgentVoiceProfile) ?? null;
    if (agent && !agent.active) agent = null;
  }
  if (!agent) {
    result.skippedCampaigns.push({ campaignId: campaign.id, reason: "agent_inactive" });
    return;
  }

  // 3. Sync terminal call outcomes into campaign_contacts and apply retry policy.
  const retryLimit = Number(campaign.retry_limit ?? 1);
  const links = await loadCampaignLinks(campaign.id);
  const nowIso = now.toISOString();

  for (const link of links) {
    if (!["queued", "calling"].includes(link.status)) continue;
    const call = link.last_call_id ? link.calls?.[0] ?? null : null;
    if (!call) {
      // A queued link without a call record (e.g. queue enqueue failed) — reset it.
      await db()
        .from("campaign_contacts")
        .update({ status: "pending", last_error: "dispatch_reset_no_call", updated_at: nowIso })
        .eq("id", link.id);
      continue;
    }
    if (!isTerminalCallStatus(call.status)) continue;

    const succeeded = call.status === "completed";
    if (succeeded) {
      await db()
        .from("campaign_contacts")
        .update({ status: "completed", last_error: null, updated_at: nowIso })
        .eq("id", link.id);
      continue;
    }

    // Non-success: retry with backoff until the retry limit is exhausted.
    if (link.attempts >= retryLimit + 1) {
      await db()
        .from("campaign_contacts")
        .update({ status: "failed", last_error: call.status, updated_at: nowIso })
        .eq("id", link.id);
    } else {
      await db()
        .from("campaign_contacts")
        .update({ status: "pending", last_error: call.status, updated_at: nowIso })
        .eq("id", link.id);
      result.retriableLinksReset += 1;
    }
  }

  // 4. Dispatch new calls, respecting max concurrency.
  const { count: inFlight, error: inFlightError } = await db()
    .from("call_requests")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaign.id)
    .in("status", NON_TERMINAL_CALL_STATUSES);
  if (inFlightError) throw inFlightError;

  const maxConcurrency = Number(campaign.max_concurrency ?? 2);
  let slots = Math.max(0, maxConcurrency - (inFlight ?? 0));
  if (slots === 0) {
    result.skippedCampaigns.push({ campaignId: campaign.id, reason: "concurrency_full" });
    return;
  }

  const candidates = (await loadCampaignLinks(campaign.id)).filter((link) => {
    if (link.status !== "pending") return false;
    // Duplicate-call prevention: honour exponential backoff between attempts.
    const elapsed = (now.getTime() - new Date(link.updated_at).getTime()) / 1000;
    return elapsed >= backoffSeconds(Number(link.attempts ?? 0));
  });

  for (const link of candidates) {
    if (slots <= 0) break;
    const contact = link.contacts;
    if (!contact) continue;

    if (contact.do_not_call) {
      await db()
        .from("campaign_contacts")
        .update({ status: "skipped", last_error: "do_not_call", updated_at: nowIso })
        .eq("id", link.id);
      continue;
    }

    const consent = await getConsentState(campaign.user_id, contact.phone_number);
    if (!consent.granted) {
      await db()
        .from("campaign_contacts")
        .update({
          status: "skipped",
          last_error: consent.reason.slice(0, 200),
          updated_at: nowIso,
        })
        .eq("id", link.id);
      await db().from("consent_logs").insert({
        user_id: campaign.user_id,
        contact_id: contact.id,
        phone_number: contact.phone_number,
        decision: "denied",
        reason: consent.reason.slice(0, 500),
      });
      continue;
    }
    await db().from("consent_logs").insert({
      user_id: campaign.user_id,
      contact_id: contact.id,
      phone_number: contact.phone_number,
      decision: "allowed",
      reason: "campaign_dispatch",
    });

    const realtime = getVoiceProvider().isConfigured() && getVoiceProvider().name !== "mock";
    const attempt = Number(link.attempts ?? 0) + 1;
    const idempotencyKey = `campaign:${campaign.id}:contact:${contact.id}:attempt:${attempt}`;

    try {
      const created = await createCallRequest({
        userId: campaign.user_id,
        recipientNumber: contact.phone_number,
        message: agent.greeting || "আসসালামু আলাইকুম, আমি একটি AI সহকারী থেকে ফোন করছি।",
        language: "bn",
        voiceId: agent.voice || "bn-BD-female",
        speed: Number(agent.voice_speed ?? 1),
        requestedVia: "dashboard",
        idempotencyKey,
        consentSource: "campaign_consent",
        conversationMode: realtime ? "realtime" : "scripted_audio",
        agentId: agent.id,
        campaignId: campaign.id,
        contactId: contact.id,
      });
      if (created.duplicate) {
        // A previous attempt already created this call; do not double-dial.
        logger.warn(
          { campaignId: campaign.id, contactId: contact.id },
          "Duplicate campaign call suppressed by idempotency key",
        );
      }
      await db()
        .from("campaign_contacts")
        .update({
          status: "queued",
          attempts: attempt,
          last_call_id: created.call.id,
          last_error: null,
          updated_at: nowIso,
        })
        .eq("id", link.id);
      slots -= 1;
      result.dispatched += 1;
    } catch (error) {
      const message = String((error as Error)?.message ?? error).slice(0, 300);
      await db()
        .from("campaign_contacts")
        .update({ status: "pending", last_error: message, updated_at: nowIso })
        .eq("id", link.id);
      logger.warn(
        { err: error, campaignId: campaign.id, contactId: contact.id },
        "Campaign call creation failed; will retry with backoff",
      );
    }
  }

  // 5. Complete the campaign when nothing is pending or in flight.
  const remaining = (await loadCampaignLinks(campaign.id)).filter((link) =>
    ["pending", "queued", "calling"].includes(link.status),
  );
  if (remaining.length === 0 && (inFlight ?? 0) === 0 && result.dispatched === 0) {
    const { error } = await db()
      .from("campaigns")
      .update({ status: "completed", ended_at: nowIso })
      .eq("id", campaign.id)
      .eq("status", "running");
    if (!error) result.completedCampaigns.push(campaign.id);
  }
}

async function loadCampaignLinks(campaignId: string): Promise<any[]> {
  const { data, error } = await db()
    .from("campaign_contacts")
    .select("*, contacts(*), calls:call_requests(id, status)")
    .eq("campaign_id", campaignId)
    .order("attempts", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export function campaignTickIntervalMs(): number {
  return config.queue.driver === "inline" ? 5_000 : 60_000;
}
