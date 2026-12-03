import { Router } from "express";
import { z } from "zod";
import { normalizeBdPhone } from "@voicebridge/shared";
import { requireAuth, requireAdmin, getAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { db } from "../lib/supabase";
import { NotFoundError, ValidationError } from "../lib/errors";
import { blockNumber, unblockNumber } from "../services/consent";
import { recordAudit } from "../lib/audit";

export const blockedRouter = Router();

blockedRouter.get(
  "/blocked-numbers",
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const { data, error } = await db()
      .from("blocked_numbers")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    res.json({ items: data ?? [] });
  }),
);

blockedRouter.post(
  "/blocked-numbers",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = z
      .object({
        phone_number: z.string().min(5).max(25).optional(),
        phoneNumber: z.string().min(5).max(25).optional(),
        reason: z.string().min(2).max(300),
      })
      .parse(req.body);
    const phoneRaw = body.phone_number ?? body.phoneNumber;
    if (!phoneRaw) throw new ValidationError("Phone number is required");
    const phone = normalizeBdPhone(phoneRaw);
    if (!phone.ok) throw new ValidationError(phone.reason);

    await blockNumber({
      phone: phone.e164,
      reason: body.reason,
      blockedBy: auth.userId,
    });
    const { data, error } = await db()
      .from("blocked_numbers")
      .select("*")
      .eq("phone_number", phone.e164)
      .single();
    if (error) throw error;

    await recordAudit({
      userId: auth.userId,
      action: "number.block",
      entityType: "blocked_number",
      entityId: data.id,
      metadata: { phone: phone.e164, reason: body.reason },
      request: req,
    });
    res.status(201).json({ blocked: data });
  }),
);

blockedRouter.delete(
  "/blocked-numbers/:id",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const { data, error } = await db()
      .from("blocked_numbers")
      .select("*")
      .eq("id", req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFoundError("Blocked number");

    await unblockNumber(data.phone_number);
    await recordAudit({
      userId: auth.userId,
      action: "number.unblock",
      entityType: "blocked_number",
      entityId: data.id,
      metadata: { phone: data.phone_number },
      request: req,
    });
    res.json({ ok: true });
  }),
);
