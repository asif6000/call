import { Router } from "express";
import { getAuth, ownerScope, requireAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { db } from "../lib/supabase";
import { getWallet } from "../services/wallet";
import { config } from "../config";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/dashboard",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);

    const { data: stats, error } = await db().rpc("dashboard_stats", {
      p_user_id: scope,
    });
    if (error) throw error;

    let callQuery = db()
      .from("call_requests")
      .select(
        "id,recipient_number,status,actual_cost,created_at,message,language,call_logs(duration_seconds,actual_cost,status)",
      )
      .order("created_at", { ascending: false })
      .limit(6);
    let smsQuery = db()
      .from("sms_commands")
      .select("id,sender_number,recipient_number,command_type,processing_status,received_at,message")
      .order("received_at", { ascending: false })
      .limit(6);
    if (scope) {
      callQuery = callQuery.eq("user_id", scope);
      smsQuery = smsQuery.eq("user_id", scope);
    }

    const [{ data: recentCalls }, { data: recentSms }, wallet] = await Promise.all([
      callQuery,
      smsQuery,
      getWallet(auth.userId),
    ]);

    res.json({
      stats,
      recent_calls: recentCalls ?? [],
      recent_sms: recentSms ?? [],
      wallet,
      providers: config.providers,
      scope: scope ? "own" : "all",
    });
  }),
);
