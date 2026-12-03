import { Router } from "express";
import { getAuth, ownerScope, requireAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { db } from "../lib/supabase";

export const analyticsRouter = Router();

const NON_TERMINAL = ["queued", "processing", "ringing", "answered"];
const ANSWERED = ["answered", "completed"];
const SUCCESSFUL = ["completed"];

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

analyticsRouter.get(
  "/analytics/overview",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const since = isoDaysAgo(days);

    let callsQuery = db()
      .from("call_requests")
      .select("id,status,created_at,campaign_id,actual_cost,call_logs(duration_seconds,actual_cost)")
      .gte("created_at", since);
    let usageQuery = db()
      .from("usage_logs")
      .select("usage_type,provider,quantity,unit,rate_per_unit,amount,currency,source,created_at")
      .gte("created_at", since);
    if (scope) {
      callsQuery = callsQuery.eq("user_id", scope);
      usageQuery = usageQuery.eq("user_id", scope);
    }

    const [{ data: calls, error: callsError }, { data: usage, error: usageError }] =
      await Promise.all([callsQuery, usageQuery]);
    if (callsError) throw callsError;
    if (usageError) throw usageError;

    const rows = calls ?? [];
    const byStatus: Record<string, number> = {};
    let totalSeconds = 0;
    let answeredCount = 0;
    let successfulCount = 0;
    let callCount = 0;
    const daily: Record<string, { total: number; answered: number; failed: number; seconds: number }> = {};
    const perCampaign: Record<string, { total: number; completed: number }> = {};

    for (const call of rows) {
      const status = String(call.status);
      // Only count the newest attempt's outcome; exclude calls still in flight
      // from answer/success denominators.
      const inFlight = NON_TERMINAL.includes(status);
      callCount += 1;
      byStatus[status] = (byStatus[status] ?? 0) + 1;

      const log = Array.isArray(call.call_logs) ? call.call_logs[0] : call.call_logs;
      const seconds = Number(log?.duration_seconds ?? 0);
      totalSeconds += seconds;

      if (ANSWERED.includes(status)) {
        answeredCount += 1;
        successfulCount += SUCCESSFUL.includes(status) ? 1 : 0;
      }

      const key = dayKey(call.created_at);
      const day = (daily[key] ??= { total: 0, answered: 0, failed: 0, seconds: 0 });
      day.total += 1;
      if (ANSWERED.includes(status)) day.answered += 1;
      if (["failed", "busy", "no_answer", "cancelled"].includes(status)) day.failed += 1;
      day.seconds += seconds;

      if (call.campaign_id) {
        const entry = (perCampaign[call.campaign_id] ??= { total: 0, completed: 0 });
        entry.total += 1;
        if (status === "completed") entry.completed += 1;
      }
      void inFlight;
    }

    // Usage costs come from usage_logs only. Amounts of 0 with rate 0 mean
    // "no rate configured" — never invent a price.
    const costByType: Record<string, number> = {
      telephony: 0,
      ai_voice: 0,
      transcription: 0,
      recording_storage: 0,
      llm: 0,
    };
    const currencies = new Set<string>();
    let unpricedUsage = 0;
    for (const row of usage ?? []) {
      const amount = Number(row.amount ?? 0);
      const rate = Number(row.rate_per_unit ?? 0);
      if (rate === 0) unpricedUsage += 1;
      costByType[row.usage_type] = (costByType[row.usage_type] ?? 0) + amount;
      if (amount > 0) currencies.add(row.currency);
    }
    const totalCost = Object.values(costByType).reduce((a, b) => a + b, 0);

    const dailySeries = Object.entries(daily)
      .map(([date, value]) => ({ date, ...value }))
      .sort((a, b) => a.date.localeCompare(b.date));

    res.json({
      period: { days, since },
      totals: {
        calls: callCount,
        answered: answeredCount,
        successful: successfulCount,
        failed:
          (byStatus.failed ?? 0) + (byStatus.busy ?? 0) + (byStatus.no_answer ?? 0),
        by_status: byStatus,
        total_minutes: Math.round(totalSeconds / 60),
        total_seconds: totalSeconds,
        average_duration_seconds:
          answeredCount > 0 ? Math.round(totalSeconds / answeredCount) : 0,
        answer_rate: callCount > 0 ? Math.round((answeredCount / callCount) * 100) : 0,
        success_rate: answeredCount > 0 ? Math.round((successfulCount / answeredCount) * 100) : 0,
      },
      costs: {
        by_type: costByType,
        total: Number(totalCost.toFixed(4)),
        currencies: Array.from(currencies),
        unpriced_records: unpricedUsage,
        note:
          unpricedUsage > 0
            ? "Some usage records have no configured rate and are not priced."
            : null,
      },
      daily: dailySeries,
    });
  }),
);

analyticsRouter.get(
  "/analytics/campaigns",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    let campaignQuery = db()
      .from("campaigns")
      .select("id,name,status,agent_id,created_at,started_at,ended_at,campaign_contacts(status,attempts)");
    let usageQuery = db()
      .from("usage_logs")
      .select("campaign_id,usage_type,amount,currency,rate_per_unit");
    if (scope) {
      campaignQuery = campaignQuery.eq("user_id", scope);
      usageQuery = usageQuery.eq("user_id", scope);
    }
    const [{ data: campaigns, error }, { data: usage, error: usageError }] = await Promise.all([
      campaignQuery,
      usageQuery,
    ]);
    if (error) throw error;
    if (usageError) throw usageError;

    const costByCampaign: Record<string, { total: number; priced: boolean }> = {};
    for (const row of usage ?? []) {
      if (!row.campaign_id) continue;
      const entry = (costByCampaign[row.campaign_id] ??= { total: 0, priced: true });
      entry.total += Number(row.amount ?? 0);
      if (Number(row.rate_per_unit ?? 0) === 0 && Number(row.quantity ?? 0) > 0) {
        entry.priced = false;
      }
    }

    const items = (campaigns ?? []).map((campaign: any) => {
      const links = campaign.campaign_contacts ?? [];
      const counts: Record<string, number> = {};
      for (const link of links) counts[link.status] = (counts[link.status] ?? 0) + 1;
      const cost = costByCampaign[campaign.id];
      return {
        id: campaign.id,
        name: campaign.name,
        status: campaign.status,
        agent_id: campaign.agent_id,
        created_at: campaign.created_at,
        started_at: campaign.started_at,
        ended_at: campaign.ended_at,
        contacts: links.length,
        contact_status: counts,
        cost: cost ? { total: Number(cost.total.toFixed(4)), fully_priced: cost.priced } : null,
      };
    });
    res.json({ items });
  }),
);

analyticsRouter.get(
  "/analytics/monthly",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const months = Math.min(Math.max(Number(req.query.months) || 6, 1), 24);
    const since = new Date();
    since.setMonth(since.getMonth() - months);
    since.setUTCDate(1);
    since.setUTCHours(0, 0, 0, 0);

    let usageQuery = db()
      .from("usage_logs")
      .select("usage_type,amount,currency,rate_per_unit,quantity,unit,created_at")
      .gte("created_at", since.toISOString());
    let callsQuery = db()
      .from("call_requests")
      .select("status,created_at,call_logs(duration_seconds)")
      .gte("created_at", since.toISOString());
    if (scope) {
      usageQuery = usageQuery.eq("user_id", scope);
      callsQuery = callsQuery.eq("user_id", scope);
    }
    const [{ data: usage, error }, { data: calls, error: callsError }] = await Promise.all([
      usageQuery,
      callsQuery,
    ]);
    if (error) throw error;
    if (callsError) throw callsError;

    const monthly: Record<string, { month: string; cost: number; by_type: Record<string, number>; calls: number; seconds: number }> = {};
    const monthKey = (iso: string) => iso.slice(0, 7);
    for (const row of usage ?? []) {
      const key = monthKey(row.created_at);
      const entry = (monthly[key] ??= { month: key, cost: 0, by_type: {}, calls: 0, seconds: 0 });
      const amount = Number(row.amount ?? 0);
      entry.cost += amount;
      entry.by_type[row.usage_type] = (entry.by_type[row.usage_type] ?? 0) + amount;
    }
    for (const call of calls ?? []) {
      const key = monthKey(call.created_at);
      const entry = (monthly[key] ??= { month: key, cost: 0, by_type: {}, calls: 0, seconds: 0 });
      entry.calls += 1;
      const log = Array.isArray(call.call_logs) ? call.call_logs[0] : call.call_logs;
      entry.seconds += Number(log?.duration_seconds ?? 0);
    }

    const items = Object.values(monthly).sort((a, b) => a.month.localeCompare(b.month));
    res.json({ items });
  }),
);
