import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { normalizeBdPhone } from "@voicebridge/shared";
import { config } from "../config";
import { db } from "../lib/supabase";

const baseUrl = (process.env.E2E_API_URL ?? `http://localhost:${config.port}`).replace(
  /\/$/,
  "",
);

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is required to run the e2e check`);
  return value;
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function poll<T>(
  label: string,
  timeoutMs: number,
  fn: () => Promise<T | null>,
): Promise<T> {
  const started = Date.now();
  let lastError: Error | null = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error as Error;
    }
    await sleep(1000);
  }
  const suffix = lastError ? ` Last error: ${lastError.message}` : "";
  throw new Error(`Timed out waiting for ${label} after ${timeoutMs}ms.${suffix}`);
}

async function main() {
  if (config.isProduction) {
    throw new Error("The e2e script is disabled in production");
  }
  if (!config.supabase.configured) {
    throw new Error("Supabase is not configured for the API");
  }
  if (config.queue.driver === "bullmq" && !config.queue.redisUrl) {
    throw new Error("QUEUE_DRIVER=bullmq requires REDIS_URL");
  }

  const adminEmail = required(config.seed.adminEmail, "SEED_ADMIN_EMAIL");
  const adminPassword = required(config.seed.adminPassword, "SEED_ADMIN_PASSWORD");
  const senderRaw = required(config.seed.senderNumber, "SEED_SENDER_NUMBER");
  const recipientRaw = required(config.seed.recipientNumber, "SEED_RECIPIENT_NUMBER");
  const anonKey = required(
    config.supabase.anonKey,
    "NEXT_PUBLIC_SUPABASE_ANON_KEY (needed to obtain an admin session)",
  );

  const sender = normalizeBdPhone(senderRaw);
  if (!sender.ok) throw new Error(`Invalid SEED_SENDER_NUMBER: ${sender.reason}`);
  const recipient = normalizeBdPhone(recipientRaw);
  if (!recipient.ok) throw new Error(`Invalid SEED_RECIPIENT_NUMBER: ${recipient.reason}`);

  console.log(`Checking API health at ${baseUrl}…`);
  const healthResponse = await fetch(`${baseUrl}/api/health`).catch(() => null);
  if (!healthResponse?.ok) {
    throw new Error(
      `API is not reachable at ${baseUrl}. Start it with "npm run dev" (or npm run dev:api) and try again.`,
    );
  }
  const health: any = await healthResponse.json();
  console.log(`API status: ${health.status} (${health.environment})`);

  const supabase = createClient(config.supabase.url!, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: adminEmail,
    password: adminPassword,
  });
  if (authError || !authData.session) {
    throw new Error(
      `Admin sign-in failed: ${authError?.message ?? "no session"}. Run npm run seed first.`,
    );
  }
  const accessToken = authData.session.access_token;

  const messageId = `e2e-${Date.now()}`;
  const smsBody = {
    id: messageId,
    from: sender.e164,
    to: config.telephony.fromNumber ?? undefined,
    text: `CALL ${recipient.national} এটি একটি স্বয়ংক্রিয় পরীক্ষামূলক কল বার্তা।`,
    timestamp: new Date().toISOString(),
  };
  const rawBody = JSON.stringify(smsBody);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.sms.webhookSecret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    headers["x-sms-timestamp"] = timestamp;
    headers["x-sms-signature"] = crypto
      .createHmac("sha256", config.sms.webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest("hex");
  } else if (!config.sms.allowUnsigned) {
    throw new Error(
      "SMS_WEBHOOK_SECRET is not set and SMS_ALLOW_UNSIGNED is false; the webhook will be rejected.",
    );
  }

  console.log("Sending signed inbound SMS webhook…");
  const smsResponse = await fetch(`${baseUrl}/api/webhooks/sms/inbound`, {
    method: "POST",
    headers,
    body: rawBody,
  });
  const smsResult: any = await smsResponse.json();
  if (!smsResponse.ok) {
    throw new Error(
      `SMS webhook failed (${smsResponse.status}): ${JSON.stringify(smsResult)}`,
    );
  }
  console.log(`SMS result: ${JSON.stringify(smsResult)}`);
  if (!smsResult.accepted) {
    throw new Error(`SMS command was not accepted: ${smsResult.reason ?? "unknown reason"}`);
  }
  if (smsResult.duplicate) {
    throw new Error("Unexpected duplicate SMS message id; retry the e2e check");
  }

  const smsCommand = await poll("SMS command record", 15_000, async () => {
    const { data, error } = await db()
      .from("sms_commands")
      .select("*")
      .eq("provider_message_id", messageId)
      .maybeSingle();
    if (error) throw error;
    return data ?? null;
  });
  if (smsCommand.command_type !== "CALL") {
    throw new Error(`Parsed command was ${smsCommand.command_type}, expected CALL`);
  }

  const call = await poll("call request", 15_000, async () => {
    const { data, error } = await db()
      .from("call_requests")
      .select("*")
      .eq("sms_command_id", smsCommand.id)
      .maybeSingle();
    if (error) throw error;
    return data ?? null;
  });
  console.log(`Call request created: ${call.id} (${call.status})`);

  const callLog = await poll("worker processing and provider call log", 90_000, async () => {
    const { data, error } = await db()
      .from("call_logs")
      .select("*")
      .eq("call_request_id", call.id)
      .maybeSingle();
    if (error) throw error;
    return data?.provider_call_id ? data : null;
  });
  console.log(`Provider call created: ${callLog.provider_call_id}`);

  const audio = await poll("generated call audio", 20_000, async () => {
    const { data, error } = await db()
      .from("generated_audio")
      .select("id,duration_seconds,provider,voice_id,size_bytes")
      .eq("call_request_id", call.id)
      .maybeSingle();
    if (error) throw error;
    return data ?? null;
  });
  console.log(
    `Audio ready: ${audio.duration_seconds}s via ${audio.provider}/${audio.voice_id} (${audio.size_bytes} bytes)`,
  );

  async function simulate(status: "answered" | "completed", durationSeconds?: number) {
    const response = await fetch(`${baseUrl}/api/dev/telephony/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        call_request_id: call.id,
        status,
        duration_seconds: durationSeconds,
      }),
    });
    const result: any = await response.json();
    if (!response.ok) {
      throw new Error(`Simulator failed for ${status}: ${JSON.stringify(result)}`);
    }
    return result;
  }

  console.log("Simulating answered event…");
  await simulate("answered");
  console.log("Simulating completed event (12s)…");
  await simulate("completed", 12);

  const finalCall = await poll("completed call status", 20_000, async () => {
    const { data, error } = await db()
      .from("call_requests")
      .select("id,status,actual_cost,error_message")
      .eq("id", call.id)
      .maybeSingle();
    if (error) throw error;
    return data?.status === "completed" ? data : null;
  });
  if (finalCall.error_message) {
    throw new Error(`Completed call has an error: ${finalCall.error_message}`);
  }

  const finalLog = await poll("settled call log", 15_000, async () => {
    const { data, error } = await db()
      .from("call_logs")
      .select("status,duration_seconds,actual_cost,charged")
      .eq("call_request_id", call.id)
      .maybeSingle();
    if (error) throw error;
    return data?.charged ? data : null;
  });

  const events = await db()
    .from("call_events")
    .select("status,detail")
    .eq("call_request_id", call.id)
    .order("created_at", { ascending: true });
  if (events.error) throw events.error;
  const statuses = (events.data ?? []).map((event: any) => event.status);
  for (const expected of ["processing", "ringing", "answered", "completed"]) {
    if (!statuses.includes(expected)) {
      throw new Error(`Missing expected call event: ${expected}`);
    }
  }

  console.log("Verifying SMS idempotency…");
  const duplicateResponse = await fetch(`${baseUrl}/api/webhooks/sms/inbound`, {
    method: "POST",
    headers,
    body: rawBody,
  });
  const duplicateResult: any = await duplicateResponse.json();
  if (!duplicateResponse.ok || duplicateResult.duplicate !== true) {
    throw new Error(`Duplicate webhook was not handled idempotently: ${JSON.stringify(duplicateResult)}`);
  }

  const { count: duplicateCalls, error: duplicateCountError } = await db()
    .from("call_requests")
    .select("id", { count: "exact", head: true })
    .eq("sms_command_id", smsCommand.id);
  if (duplicateCountError) throw duplicateCountError;
  if ((duplicateCalls ?? 0) !== 1) {
    throw new Error(`Expected exactly one call for the SMS, found ${duplicateCalls}`);
  }

  console.log("");
  console.log("E2E check passed.");
  console.log(`  SMS command:  ${smsCommand.id}`);
  console.log(`  Call request: ${call.id}`);
  console.log(`  Status:       ${finalCall.status} (${finalLog.duration_seconds}s)`);
  console.log(`  Actual cost:  ${Number(finalLog.actual_cost ?? 0).toFixed(2)} ${config.telephony.currency}`);
  console.log(`  Events:       ${statuses.join(" → ")}`);
  console.log(`  Dashboard:    ${config.webAppUrl}/calls?highlight=${call.id}`);
}

main().catch((error) => {
  console.error("");
  console.error("E2E check failed:", error instanceof Error ? error.message : error);
  if (String((error as Error)?.message ?? "").includes("worker")) {
    console.error("Start the worker with: npm run dev:worker");
  }
  process.exitCode = 1;
});
