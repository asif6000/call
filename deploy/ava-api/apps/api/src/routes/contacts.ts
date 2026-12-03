import { Router } from "express";
import { z } from "zod";
import { normalizeBdPhone } from "@voicebridge/shared";
import { requireAuth, getAuth, ownerScope } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { db } from "../lib/supabase";
import { NotFoundError, ValidationError } from "../lib/errors";
import { blockNumber, grantConsent, revokeConsent } from "../services/consent";
import { recordAudit } from "../lib/audit";

export const contactsRouter = Router();

const createSchema = z.object({
  name: z.string().min(1).max(120),
  phone_number: z.string().min(5).max(25).optional(),
  phoneNumber: z.string().min(5).max(25).optional(),
  notes: z.string().max(500).optional(),
  consent_confirmed: z.boolean().optional(),
  consentConfirmed: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  phone_number: z.string().min(5).max(25).optional(),
  phoneNumber: z.string().min(5).max(25).optional(),
  notes: z.string().max(500).nullable().optional(),
});

async function getContact(id: string, scope: string | null): Promise<any> {
  let query = db().from("contacts").select("*").eq("id", id);
  if (scope) query = query.eq("user_id", scope);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  if (!data) throw new NotFoundError("Contact");
  return data;
}

contactsRouter.get(
  "/contacts",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    let query = db()
      .from("contacts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (scope) query = query.eq("user_id", scope);
    if (typeof req.query.search === "string" && req.query.search) {
      const term = req.query.search.replace(/[%_]/g, "").slice(0, 50);
      query = query.or(`name.ilike.%${term}%,phone_number.ilike.%${term}%`);
    }
    if (typeof req.query.consent === "string" && req.query.consent) {
      query = query.eq("consent_status", req.query.consent);
    }
    const { data, error } = await query;
    if (error) throw error;
    res.json({ items: data ?? [] });
  }),
);

contactsRouter.post(
  "/contacts",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = createSchema.parse(req.body);
    const phoneRaw = body.phone_number ?? body.phoneNumber;
    if (!phoneRaw) throw new ValidationError("Phone number is required");
    const phone = normalizeBdPhone(phoneRaw);
    if (!phone.ok) throw new ValidationError(phone.reason);

    const consentConfirmed = body.consent_confirmed ?? body.consentConfirmed ?? false;
    const now = new Date().toISOString();

    const { data, error } = await db()
      .from("contacts")
      .insert({
        user_id: auth.userId,
        name: body.name,
        phone_number: phone.e164,
        notes: body.notes ?? null,
        consent_status: consentConfirmed ? "granted" : "pending",
        consent_timestamp: consentConfirmed ? now : null,
      })
      .select("*")
      .single();
    if (error) {
      if (error.code === "23505") {
        throw new ValidationError("A contact with this phone number already exists");
      }
      throw error;
    }

    if (consentConfirmed) {
      await grantConsent({
        userId: auth.userId,
        phone: phone.e164,
        source: "contact_creation",
        metadata: { contact_id: data.id },
      });
    }

    await recordAudit({
      userId: auth.userId,
      action: "contact.create",
      entityType: "contact",
      entityId: data.id,
      metadata: { phone: phone.e164, consent: consentConfirmed },
      request: req,
    });

    res.status(201).json({ contact: data });
  }),
);

contactsRouter.get(
  "/contacts/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const contact = await getContact(req.params.id, scope);
    const { data: consent } = await db()
      .from("consent_records")
      .select("*")
      .eq("phone_number", contact.phone_number)
      .eq("user_id", contact.user_id)
      .order("consent_timestamp", { ascending: false })
      .limit(20);
    res.json({ contact, consent_records: consent ?? [] });
  }),
);

contactsRouter.put(
  "/contacts/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);
    const existing = await getContact(req.params.id, scope);
    const body = updateSchema.parse(req.body);
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.notes !== undefined) patch.notes = body.notes;

    const phoneRaw = body.phone_number ?? body.phoneNumber;
    if (phoneRaw !== undefined) {
      const phone = normalizeBdPhone(phoneRaw);
      if (!phone.ok) throw new ValidationError(phone.reason);
      if (phone.e164 !== existing.phone_number) {
        patch.phone_number = phone.e164;
        patch.consent_status = "pending";
        patch.consent_timestamp = null;
      }
    }
    if (Object.keys(patch).length === 0) {
      throw new ValidationError("No changes supplied");
    }

    let query = db().from("contacts").update(patch).eq("id", existing.id);
    if (scope) query = query.eq("user_id", scope);
    const { data, error } = await query.select("*").single();
    if (error) {
      if (error.code === "23505") throw new ValidationError("Phone number already exists");
      throw error;
    }

    await recordAudit({
      userId: auth.userId,
      action: "contact.update",
      entityType: "contact",
      entityId: existing.id,
      metadata: patch,
      request: req,
    });
    res.json({ contact: data });
  }),
);

contactsRouter.delete(
  "/contacts/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);
    const contact = await getContact(req.params.id, scope);
    let query = db().from("contacts").delete().eq("id", contact.id);
    if (scope) query = query.eq("user_id", scope);
    const { error } = await query;
    if (error) throw error;
    await recordAudit({
      userId: auth.userId,
      action: "contact.delete",
      entityType: "contact",
      entityId: contact.id,
      metadata: { phone: contact.phone_number },
      request: req,
    });
    res.json({ ok: true });
  }),
);

contactsRouter.post(
  "/contacts/:id/consent",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);
    const contact = await getContact(req.params.id, scope);
    const body = z
      .object({ source: z.string().max(100).optional() })
      .parse(req.body ?? {});

    await grantConsent({
      userId: contact.user_id,
      phone: contact.phone_number,
      source: body.source ?? "admin_confirmation",
      metadata: { granted_by: auth.userId, contact_id: contact.id },
    });
    const { data } = await db().from("contacts").select("*").eq("id", contact.id).single();
    await recordAudit({
      userId: auth.userId,
      action: "consent.grant",
      entityType: "contact",
      entityId: contact.id,
      metadata: { phone: contact.phone_number },
      request: req,
    });
    res.json({ contact: data });
  }),
);

contactsRouter.post(
  "/contacts/:id/revoke-consent",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);
    const contact = await getContact(req.params.id, scope);
    await revokeConsent({
      userId: contact.user_id,
      phone: contact.phone_number,
      source: "admin_revocation",
      metadata: { revoked_by: auth.userId, contact_id: contact.id },
    });
    const { data } = await db().from("contacts").select("*").eq("id", contact.id).single();
    await recordAudit({
      userId: auth.userId,
      action: "consent.revoke",
      entityType: "contact",
      entityId: contact.id,
      metadata: { phone: contact.phone_number },
      request: req,
    });
    res.json({ contact: data });
  }),
);

contactsRouter.post(
  "/contacts/:id/block",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);
    const contact = await getContact(req.params.id, scope);
    const body = z
      .object({ reason: z.string().max(300).optional() })
      .parse(req.body ?? {});
    await blockNumber({
      phone: contact.phone_number,
      reason: body.reason ?? `Blocked from contact ${contact.name}`,
      blockedBy: auth.userId,
    });
    await revokeConsent({
      userId: contact.user_id,
      phone: contact.phone_number,
      source: "contact_block",
      metadata: { blocked_by: auth.userId },
    });
    await recordAudit({
      userId: auth.userId,
      action: "contact.block",
      entityType: "contact",
      entityId: contact.id,
      metadata: { phone: contact.phone_number },
      request: req,
    });
    res.json({ ok: true });
  }),
);

contactsRouter.get(
  "/contacts/:id/calls",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const contact = await getContact(req.params.id, scope);
    const { data, error } = await db()
      .from("call_requests")
      .select("*, call_logs(duration_seconds,actual_cost,provider_call_id,status)")
      .eq("recipient_number", contact.phone_number)
      .eq("user_id", contact.user_id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    res.json({ items: data ?? [] });
  }),
);
