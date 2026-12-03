import { Router } from "express";
import { z } from "zod";
import { requireAuth, getAuth, ownerScope } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { db } from "../lib/supabase";
import { logger } from "../lib/logger";
import { NotFoundError, ValidationError } from "../lib/errors";
import { runCampaignTick } from "../services/campaigns/dispatcher";
import { recordAudit } from "../lib/audit";

export const agentsCampaignsRouter = Router();

function scopeQuery(req: any, query: any) {
  const scope = ownerScope(req);
  return scope ? query.eq("user_id", scope) : query;
}

agentsCampaignsRouter.get(
  "/agents",
  requireAuth,
  asyncHandler(async (req, res) => {
    let query = db().from("agents").select("*").order("created_at", { ascending: false });
    const { data, error } = await scopeQuery(req, query);
    if (error) throw error;
    res.json({ items: data ?? [] });
  }),
);

const agentSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(1000).optional().nullable(),
  business_name: z.string().max(160).optional().nullable(),
  business_information: z.string().max(5000).optional().nullable(),
  system_instructions: z.string().max(10000).optional().nullable(),
  greeting: z.string().max(1000).optional().nullable(),
  voice: z.string().max(80).optional().nullable(),
  voice_speed: z.coerce.number().min(0.5).max(2).optional(),
  conversation_style: z.string().max(80).optional(),
  max_call_duration: z.coerce.number().int().min(30).max(3600).optional(),
  ending_instructions: z.string().max(3000).optional().nullable(),
  faqs: z.array(z.object({ question: z.string(), answer: z.string() })).optional(),
  ai_model: z.string().max(120).optional().nullable(),
  voice_provider: z.string().max(80).optional().nullable(),
  active: z.boolean().optional(),
});

agentsCampaignsRouter.post(
  "/agents",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = agentSchema.parse(req.body);
    const { data, error } = await db()
      .from("agents")
      .insert({ user_id: auth.userId, ...body })
      .select("*")
      .single();
    if (error) throw error;
    await recordAudit({ userId: auth.userId, action: "agent.create", entityType: "agent", entityId: data.id, request: req });
    res.status(201).json({ agent: data });
  }),
);

agentsCampaignsRouter.put(
  "/agents/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = agentSchema.partial().parse(req.body);
    let query = db().from("agents").update(body).eq("id", req.params.id);
    const scope = ownerScope(req);
    if (scope) query = query.eq("user_id", scope);
    const { data, error } = await query.select("*").maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundError("Agent");
    await recordAudit({ userId: auth.userId, action: "agent.update", entityType: "agent", entityId: data.id, request: req });
    res.json({ agent: data });
  }),
);

agentsCampaignsRouter.delete(
  "/agents/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    let query = db().from("agents").delete().eq("id", req.params.id);
    const scope = ownerScope(req);
    if (scope) query = query.eq("user_id", scope);
    const { error } = await query;
    if (error) throw error;
    res.json({ ok: true });
  }),
);

agentsCampaignsRouter.get(
  "/knowledge-base",
  requireAuth,
  asyncHandler(async (req, res) => {
    let query = db().from("knowledge_base").select("*").order("created_at", { ascending: false });
    const { data, error } = await scopeQuery(req, query);
    if (error) throw error;
    res.json({ items: data ?? [] });
  }),
);

const knowledgeSchema = z.object({
  title: z.string().min(1).max(160),
  content: z.string().min(1).max(30000),
  agent_id: z.string().uuid().optional().nullable(),
  tags: z.array(z.string().max(40)).optional(),
  active: z.boolean().optional(),
});

agentsCampaignsRouter.post(
  "/knowledge-base",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = knowledgeSchema.parse(req.body);
    const { data, error } = await db()
      .from("knowledge_base")
      .insert({ user_id: auth.userId, ...body })
      .select("*")
      .single();
    if (error) throw error;
    res.status(201).json({ item: data });
  }),
);

agentsCampaignsRouter.delete(
  "/knowledge-base/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    let query = db().from("knowledge_base").delete().eq("id", req.params.id);
    const scope = ownerScope(req);
    if (scope) query = query.eq("user_id", scope);
    const { error } = await query;
    if (error) throw error;
    res.json({ ok: true });
  }),
);

const campaignSchema = z.object({
  name: z.string().min(1).max(160),
  description: z.string().max(3000).optional().nullable(),
  agent_id: z.string().uuid().optional().nullable(),
  scheduled_at: z.string().datetime().optional().nullable(),
  allowed_hours: z.object({ start: z.string(), end: z.string() }).optional(),
  retry_limit: z.coerce.number().int().min(0).max(5).optional(),
  max_concurrency: z.coerce.number().int().min(1).max(50).optional(),
  contact_ids: z.array(z.string().uuid()).optional(),
});

agentsCampaignsRouter.get(
  "/campaigns",
  requireAuth,
  asyncHandler(async (req, res) => {
    let query = db().from("campaigns").select("*, campaign_contacts(id,status,attempts,contact_id)").order("created_at", { ascending: false });
    const { data, error } = await scopeQuery(req, query);
    if (error) throw error;
    res.json({ items: data ?? [] });
  }),
);

agentsCampaignsRouter.post(
  "/campaigns",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = campaignSchema.parse(req.body);
    const { contact_ids, ...campaign } = body;
    const { data, error } = await db()
      .from("campaigns")
      .insert({
        user_id: auth.userId,
        name: campaign.name,
        description: campaign.description,
        agent_id: campaign.agent_id,
        scheduled_at: campaign.scheduled_at,
        allowed_hours: campaign.allowed_hours,
        retry_limit: campaign.retry_limit,
        max_concurrency: campaign.max_concurrency,
        status: campaign.scheduled_at ? "scheduled" : "draft",
      })
      .select("*")
      .single();
    if (error) throw error;
    if (contact_ids?.length) {
      const { error: linkError } = await db()
        .from("campaign_contacts")
        .insert(contact_ids.map((contact_id) => ({ campaign_id: data.id, contact_id })));
      if (linkError) throw linkError;
    }
    await recordAudit({ userId: auth.userId, action: "campaign.create", entityType: "campaign", entityId: data.id, request: req });
    res.status(201).json({ campaign: data });
  }),
);

agentsCampaignsRouter.post(
  "/campaigns/:id/status",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = z.object({ status: z.enum(["draft", "scheduled", "running", "paused", "completed", "cancelled"]) }).parse(req.body);
    let query = db().from("campaigns").update({
      status: body.status,
      started_at: body.status === "running" ? new Date().toISOString() : undefined,
      ended_at: body.status === "completed" || body.status === "cancelled" ? new Date().toISOString() : undefined,
    }).eq("id", req.params.id);
    const scope = ownerScope(req);
    if (scope) query = query.eq("user_id", scope);
    const { data, error } = await query.select("*").maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundError("Campaign");
    await recordAudit({ userId: auth.userId, action: "campaign.status", entityType: "campaign", entityId: data.id, metadata: { status: body.status }, request: req });
    res.json({ campaign: data });
  }),
);

agentsCampaignsRouter.post(
  "/campaigns/:id/start",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);
    let campaignQuery = db().from("campaigns").select("*").eq("id", req.params.id);
    if (scope) campaignQuery = campaignQuery.eq("user_id", scope);
    const { data: campaign, error: campaignError } = await campaignQuery.maybeSingle();
    if (campaignError) throw campaignError;
    if (!campaign) throw new NotFoundError("Campaign");
    if (!campaign.agent_id) throw new ValidationError("Select an AI agent before starting the campaign");
    if (["completed", "cancelled"].includes(campaign.status)) {
      throw new ValidationError(
        `A ${campaign.status} campaign cannot be started. Create a new campaign instead.`,
      );
    }

    const { data: agent } = await db().from("agents").select("*").eq("id", campaign.agent_id).maybeSingle();
    if (!agent || !agent.active) throw new ValidationError("The selected AI agent is inactive");

    const { count: contactCount, error: countError } = await db()
      .from("campaign_contacts")
      .select("id", { count: "exact", head: true })
      .eq("campaign_id", campaign.id);
    if (countError) throw countError;
    if (!contactCount) {
      throw new ValidationError("Add at least one contact to the campaign before starting it");
    }

    // Mark the campaign running; the campaign dispatcher enqueues calls respecting
    // calling hours, max concurrency, retry limits, consent and DNC rules.
    const { data: updated, error: updateError } = await db()
      .from("campaigns")
      .update({ status: "running", started_at: campaign.started_at || new Date().toISOString() })
      .eq("id", campaign.id)
      .select("*")
      .single();
    if (updateError) throw updateError;

    // Kick off an immediate dispatch pass so the first calls start right away.
    let dispatched = 0;
    try {
      const tick = await runCampaignTick();
      dispatched = tick.dispatched;
    } catch (error) {
      logger.warn(
        { err: error, campaignId: campaign.id },
        "Immediate campaign dispatch failed; the scheduler will retry",
      );
    }

    await recordAudit({ userId: auth.userId, action: "campaign.start", entityType: "campaign", entityId: campaign.id, metadata: { contacts: contactCount, dispatched }, request: req });
    res.json({ campaign: updated, contacts: contactCount, dispatched });
  }),
);
