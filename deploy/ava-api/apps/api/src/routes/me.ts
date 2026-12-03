import { Router } from "express";
import { requireAuth, getAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { db } from "../lib/supabase";
import { getWallet } from "../services/wallet";

export const meRouter = Router();

meRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const [{ data: profile, error }, wallet] = await Promise.all([
      db().from("profiles").select("id,full_name,email,role,created_at").eq("id", auth.userId).maybeSingle(),
      getWallet(auth.userId),
    ]);
    if (error) throw error;
    res.json({ profile, wallet, role: auth.role });
  }),
);
