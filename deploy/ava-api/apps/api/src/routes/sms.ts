import { Router } from "express";
import { requireAuth, getAuth, ownerScope } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { db } from "../lib/supabase";
import { NotFoundError } from "../lib/errors";

export const smsRouter = Router();

smsRouter.get(
  "/sms-commands",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const page = Math.max(Number(req.query.page ?? 1) || 1, 1);
    const pageSize = Math.min(
      Math.max(Number(req.query.page_size ?? req.query.pageSize ?? 20) || 20, 1),
      100,
    );
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = db()
      .from("sms_commands")
      .select("*", { count: "exact" })
      .order("received_at", { ascending: false })
      .range(from, to);

    if (scope) query = query.eq("user_id", scope);
    if (typeof req.query.status === "string" && req.query.status) {
      query = query.eq("processing_status", req.query.status);
    }
    if (typeof req.query.command_type === "string" && req.query.command_type) {
      query = query.eq("command_type", req.query.command_type);
    }
    if (typeof req.query.sender === "string" && req.query.sender) {
      query = query.ilike("sender_number", `%${req.query.sender.replace(/[%_]/g, "")}%`);
    }
    if (typeof req.query.recipient === "string" && req.query.recipient) {
      query = query.ilike(
        "recipient_number",
        `%${req.query.recipient.replace(/[%_]/g, "")}%`,
      );
    }
    if (typeof req.query.search === "string" && req.query.search) {
      const term = req.query.search.replace(/[%_]/g, "").slice(0, 50);
      query = query.or(`message.ilike.%${term}%,sender_number.ilike.%${term}%,recipient_number.ilike.%${term}%`);
    }
    if (typeof req.query.from === "string" && req.query.from) {
      query = query.gte("received_at", req.query.from);
    }
    if (typeof req.query.to === "string" && req.query.to) {
      query = query.lte("received_at", req.query.to);
    }

    const { data, error, count } = await query;
    if (error) throw error;

    const rows = data ?? [];
    const smsIds = rows.map((row: any) => row.id);
    let callRows: any[] = [];
    if (smsIds.length > 0) {
      const { data: calls, error: callsError } = await db()
        .from("call_requests")
        .select("id,sms_command_id,status,error_message,actual_cost")
        .in("sms_command_id", smsIds);
      if (callsError) throw callsError;
      callRows = calls ?? [];
    }

    const callIds = callRows.map((call) => call.id);
    let audioRows: any[] = [];
    if (callIds.length > 0) {
      const { data: audio, error: audioError } = await db()
        .from("generated_audio")
        .select("call_request_id,duration_seconds,provider,created_at")
        .in("call_request_id", callIds);
      if (audioError) throw audioError;
      audioRows = audio ?? [];
    }

    const items = rows.map((row: any) => {
      const call = callRows.find((item) => item.sms_command_id === row.id) ?? null;
      const audio = call
        ? audioRows.find((item) => item.call_request_id === call.id) ?? null
        : null;
      return { ...row, call, audio };
    });

    res.json({
      items,
      total: count ?? 0,
      page,
      pageSize,
    });
  }),
);

smsRouter.get(
  "/sms-commands/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    let query = db().from("sms_commands").select("*").eq("id", req.params.id);
    if (scope) query = query.eq("user_id", scope);
    const { data: sms, error } = await query.maybeSingle();
    if (error) throw error;
    if (!sms) throw new NotFoundError("SMS command");

    const [{ data: call }, { data: events }] = await Promise.all([
      db()
        .from("call_requests")
        .select("*")
        .eq("sms_command_id", sms.id)
        .maybeSingle(),
      db()
        .from("audit_logs")
        .select("id,action,metadata,created_at")
        .eq("entity_id", sms.id)
        .order("created_at", { ascending: true }),
    ]);

    let callEvents: any[] = [];
    if (call) {
      const { data } = await db()
        .from("call_events")
        .select("*")
        .eq("call_request_id", call.id)
        .order("created_at", { ascending: true });
      callEvents = data ?? [];
    }

    res.json({ ...sms, call: call ?? null, call_events: callEvents, audit_events: events ?? [] });
  }),
);
