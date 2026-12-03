import { buildCallScript } from "@voicebridge/shared";
import { db } from "../lib/supabase";
import { logger } from "../lib/logger";
import { getConsentState } from "../services/consent";
import { generateSpeech, getTtsProvider } from "../services/tts";
import {
  createSignedAudioUrl,
  findCallAudio,
  storeCallAudio,
} from "../services/audio";
import { getTelephonyProvider, telephonyWebhookUrl } from "../services/telephony";
import { settleCallWallet } from "../services/wallet";
import { ConfigurationError } from "../lib/errors";

async function addEvent(callRequestId: string, status: string, detail: string) {
  await db().from("call_events").insert({
    call_request_id: callRequestId,
    status,
    detail,
  });
}

async function updateSmsStatus(
  smsCommandId: string | null,
  status: "processing" | "completed" | "failed",
  error?: string,
) {
  if (!smsCommandId) return;
  await db()
    .from("sms_commands")
    .update({
      processing_status: status,
      ...(status === "completed" || status === "failed"
        ? { processed_at: new Date().toISOString() }
        : {}),
      ...(error ? { error_message: error.slice(0, 500) } : {}),
    })
    .eq("id", smsCommandId);
}

async function failCall(call: any, reason: string): Promise<void> {
  const message = reason.slice(0, 500);
  const { data: current } = await db()
    .from("call_requests")
    .select("status")
    .eq("id", call.id)
    .maybeSingle();

  if (current && ["completed", "busy", "no_answer", "failed", "cancelled"].includes(current.status)) {
    return;
  }

  const now = new Date().toISOString();
  await db()
    .from("call_requests")
    .update({ status: "failed", error_message: message })
    .eq("id", call.id);

  await db()
    .from("call_logs")
    .upsert(
      {
        call_request_id: call.id,
        provider: call.provider ?? null,
        status: "failed",
        ended_at: now,
        failure_reason: message,
        charged: true,
      },
      { onConflict: "call_request_id" },
    );

  try {
    await settleCallWallet({
      userId: call.user_id,
      callRequestId: call.id,
      heldAmount: Number(call.held_amount ?? 0),
      actualCost: 0,
      outcome: "failed",
      description: "Call failed - reserve released",
    });
  } catch (error) {
    logger.error({ err: error, callRequestId: call.id }, "Refund after call failure failed");
  }

  await addEvent(call.id, "failed", message);
  await updateSmsStatus(call.sms_command_id, "failed", message);
}

export async function processCall(callRequestId: string): Promise<void> {
  const { data: call, error } = await db()
    .from("call_requests")
    .select("*")
    .eq("id", callRequestId)
    .maybeSingle();
  if (error) throw error;
  if (!call) {
    logger.warn({ callRequestId }, "Call request not found for worker");
    return;
  }
  if (call.status !== "queued") {
    logger.info(
      { callRequestId, status: call.status },
      "Call is not queued; skipping worker",
    );
    return;
  }

  const timeoutSeconds = 90;
  let providerCreated = false;

  try {
    const consent = await getConsentState(call.user_id, call.recipient_number);
    if (!consent.granted) {
      throw new ConfigurationError(
        `Cannot place call: ${consent.reason}`,
      );
    }

    const tts = getTtsProvider();
    if (!tts.isConfigured()) {
      throw new ConfigurationError("TTS provider is not configured");
    }
    const telephony = getTelephonyProvider();
    if (!telephony.isConfigured()) {
      throw new ConfigurationError("Telephony provider is not configured");
    }

    await db()
      .from("call_requests")
      .update({ status: "processing" })
      .eq("id", call.id);
    await addEvent(call.id, "processing", "Preparing AI voice audio");
    await updateSmsStatus(call.sms_command_id, "processing");

    let audioPath: string | null = null;
    let durationSeconds = Number(call.estimated_seconds ?? 0) - 10;

    const existingAudio = await findCallAudio(call.id);
    if (existingAudio) {
      audioPath = existingAudio.storage_path;
      durationSeconds = existingAudio.duration_seconds;
    } else {
      const script = buildCallScript(call.message, call.language);
      const speech = await generateSpeech({
        text: script,
        language: call.language,
        voiceId: call.voice_id,
        speed: Number(call.voice_speed ?? 1),
      });
      const stored = await storeCallAudio({
        callRequestId: call.id,
        userId: call.user_id,
        speech,
      });
      audioPath = stored.storage_path;
      durationSeconds = stored.duration_seconds;
      await addEvent(
        call.id,
        "processing",
        `Audio generated (${stored.duration_seconds}s, ${stored.provider})`,
      );
    }

    const { data: latest } = await db()
      .from("call_requests")
      .select("status")
      .eq("id", call.id)
      .maybeSingle();
    if (!latest || latest.status !== "processing") {
      logger.info({ callRequestId }, "Call cancelled while preparing audio");
      return;
    }

    const audioUrl = await createSignedAudioUrl(audioPath);

    const result = await telephony.createCall({
      to: call.recipient_number,
      audioUrl,
      callRequestId: call.id,
      webhookUrl: telephonyWebhookUrl(),
    });
    providerCreated = true;

    const now = new Date().toISOString();
    const { data: claimed, error: claimError } = await db()
      .from("call_requests")
      .update({
        status: result.status,
        provider: telephony.name,
        updated_at: now,
      })
      .eq("id", call.id)
      .eq("status", "processing")
      .select("id");
    if (claimError) throw claimError;

    if (!claimed || claimed.length === 0) {
      const { data: latestAfter } = await db()
        .from("call_requests")
        .select("status")
        .eq("id", call.id)
        .maybeSingle();

      if (latestAfter?.status === "cancelled") {
        try {
          await telephony.terminateCall(result.providerCallId);
        } catch (terminateError) {
          logger.error(
            { err: terminateError, callRequestId: call.id },
            "Failed to terminate provider call after cancellation",
          );
        }
        await addEvent(
          call.id,
          "cancelled",
          `Provider call ${result.providerCallId} terminated because the request was cancelled`,
        );
        await updateSmsStatus(
          call.sms_command_id,
          "failed",
          "Call cancelled before provider confirmation",
        );
      } else {
        await updateSmsStatus(
          call.sms_command_id,
          latestAfter?.status === "failed" ? "failed" : "completed",
        );
        logger.warn(
          {
            callRequestId: call.id,
            status: latestAfter?.status ?? "unknown",
            providerCallId: result.providerCallId,
          },
          "Skipped worker persistence because call state advanced concurrently",
        );
      }
      return;
    }

    await db()
      .from("call_logs")
      .upsert(
        {
          call_request_id: call.id,
          provider: telephony.name,
          provider_call_id: result.providerCallId,
          status: result.status,
          duration_seconds: null,
          started_at: now,
          provider_payload: result.raw ?? null,
        },
        { onConflict: "call_request_id" },
      );

    await addEvent(
      call.id,
      result.status,
      `Outbound call created with ${telephony.name} (${result.providerCallId})`,
    );
    await updateSmsStatus(call.sms_command_id, "completed");

    logger.info(
      {
        callRequestId: call.id,
        provider: telephony.name,
        providerCallId: result.providerCallId,
        audioDuration: durationSeconds,
      },
      "Outbound call created",
    );
  } catch (error) {
    const message = (error as Error)?.message ?? String(error);
    if (providerCreated) {
      logger.error(
        { err: error, callRequestId: call.id },
        "Call was created at provider but post-creation persistence failed",
      );
      return;
    }
    logger.error({ err: error, callRequestId: call.id }, "Call processing failed");
    await failCall(call, message);
    void timeoutSeconds;
  }
}
