import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireAdmin, getAuth, ownerScope } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import {
  getWallet,
  listWalletTransactions,
  topUpWallet,
} from "../services/wallet";
import { recordAudit } from "../lib/audit";
import { db } from "../lib/supabase";
import { NotFoundError, ValidationError } from "../lib/errors";

export const walletRouter = Router();

walletRouter.get(
  "/wallet",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const wallet = await getWallet(auth.userId);
    res.json({ wallet });
  }),
);

walletRouter.get(
  "/wallet/transactions",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const all = req.query.all === "true" && auth.role === "admin";
    const requestedUser =
      typeof req.query.user_id === "string" ? req.query.user_id : null;
    const scope = all ? requestedUser : auth.userId;
    const page = Math.max(Number(req.query.page ?? 1) || 1, 1);
    const pageSize = Math.min(
      Math.max(Number(req.query.page_size ?? req.query.pageSize ?? 25) || 25, 1),
      100,
    );
    const type =
      typeof req.query.type === "string" && req.query.type.trim()
        ? req.query.type.trim()
        : null;
    const allowedTypes = ["topup", "call_reserve", "call_charge", "refund", "adjustment"];
    if (type && !allowedTypes.includes(type)) {
      throw new ValidationError("Invalid transaction type");
    }
    const from =
      typeof req.query.from === "string" && req.query.from.trim()
        ? req.query.from.trim()
        : null;
    const to =
      typeof req.query.to === "string" && req.query.to.trim()
        ? req.query.to.trim()
        : null;
    const search =
      typeof req.query.search === "string" && req.query.search.trim()
        ? req.query.search.trim()
        : null;
    const result = await listWalletTransactions({
      userId: scope,
      limit: pageSize,
      offset: (page - 1) * pageSize,
      type,
      from,
      to,
      search,
    });
    res.json({ ...result, page, pageSize });
  }),
);

walletRouter.post(
  "/wallet/topup",
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const body = z
      .object({
        amount: z.coerce.number().positive().max(1_000_000),
        description: z.string().min(3).max(300),
        user_id: z.string().uuid().optional(),
      })
      .parse(req.body);

    const targetUserId = body.user_id ?? auth.userId;
    const { data: profile, error } = await db()
      .from("profiles")
      .select("id,email")
      .eq("id", targetUserId)
      .maybeSingle();
    if (error) throw error;
    if (!profile) throw new NotFoundError("User");

    const wallet = await topUpWallet({
      userId: targetUserId,
      amount: body.amount,
      description: body.description,
      adminId: auth.userId,
    });

    await recordAudit({
      userId: auth.userId,
      action: "wallet.topup",
      entityType: "wallet",
      entityId: wallet.id,
      metadata: {
        target_user_id: targetUserId,
        amount: body.amount,
        description: body.description,
      },
      request: req,
    });

    res.json({ wallet, note: "Manual credit recorded. This is not a payment gateway charge." });
  }),
);

walletRouter.get(
  "/wallet/all",
  requireAuth,
  requireAdmin,
  asyncHandler(async (_req, res) => {
    const scope = ownerScope(_req);
    void scope;
    const { data, error } = await db()
      .from("wallets")
      .select("*, profiles(email,full_name)")
      .order("updated_at", { ascending: false });
    if (error) throw error;
    res.json({ items: data ?? [] });
  }),
);
