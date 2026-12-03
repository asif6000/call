import { Router } from "express";
import { z } from "zod";
import { normalizeBdPhone } from "@voicebridge/shared";
import { requireAuth, requireAdmin, getAuth, ownerScope } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { db } from "../lib/supabase";
import { NotFoundError, ValidationError } from "../lib/errors";
import { recordAudit } from "../lib/audit";

export const sendersRouter = Router();

sendersRouter.get(
  "/senders",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    let query = db()
      .from("authorized_senders")
      .select("*")
      .order("created_at", { ascending: false });
    if (scope) query = query.eq("user_id", scope);
    const { data, error } = await query;
    if (error) throw error;
    res.json({ items: data ?? [] });
  }),
);

sendersRouter.post(
  "/senders",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = z
      .object({
        phone_number: z.string().min(5).max(25).optional(),
        phoneNumber: z.string().min(5).max(25).optional(),
        label: z.string().max(120).optional(),
        user_id: z.string().uuid().optional(),
      })
      .parse(req.body);

    const phoneRaw = body.phone_number ?? body.phoneNumber;
    if (!phoneRaw) throw new ValidationError("Phone number is required");
    const phone = normalizeBdPhone(phoneRaw);
    if (!phone.ok) throw new ValidationError(phone.reason);

    const userId = body.user_id ?? auth.userId;
    const { data: profile, error: profileError } = await db()
      .from("profiles")
      .select("id")
      .eq("id", userId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) throw new NotFoundError("User");

    const { data, error } = await db()
      .from("authorized_senders")
      .insert({
        user_id: userId,
        phone_number: phone.e164,
        label: body.label ?? null,
      })
      .select("*")
      .single();
    if (error) {
      if (error.code === "23505") {
        throw new ValidationError("This phone number is already an authorized sender");
      }
      throw error;
    }

    await recordAudit({
      userId: auth.userId,
      action: "sender.create",
      entityType: "authorized_sender",
      entityId: data.id,
      metadata: { phone: phone.e164, owner: userId },
      request: req,
    });
    res.status(201).json({ sender: data });
  }),
);

sendersRouter.put(
  "/senders/:id",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = z
      .object({
        label: z.string().max(120).nullable().optional(),
        is_active: z.boolean().optional(),
        isActive: z.boolean().optional(),
      })
      .parse(req.body);

    const patch: Record<string, unknown> = {};
    if (body.label !== undefined) patch.label = body.label;
    const isActive = body.is_active ?? body.isActive;
    if (isActive !== undefined) patch.is_active = isActive;
    if (Object.keys(patch).length === 0) throw new ValidationError("No changes supplied");

    const { data, error } = await db()
      .from("authorized_senders")
      .update(patch)
      .eq("id", req.params.id)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundError("Authorized sender");

    await recordAudit({
      userId: auth.userId,
      action: "sender.update",
      entityType: "authorized_sender",
      entityId: data.id,
      metadata: patch,
      request: req,
    });
    res.json({ sender: data });
  }),
);

sendersRouter.delete(
  "/senders/:id",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const { data, error } = await db()
      .from("authorized_senders")
      .delete()
      .eq("id", req.params.id)
      .select("id,phone_number")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundError("Authorized sender");
    await recordAudit({
      userId: auth.userId,
      action: "sender.delete",
      entityType: "authorized_sender",
      entityId: data.id,
      metadata: { phone: data.phone_number },
      request: req,
    });
    res.json({ ok: true });
  }),
);
