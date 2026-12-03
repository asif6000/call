import {
  normalizeBdPhone,
  parseSmsCommand,
  type SupportedLanguage,
} from "@voicebridge/shared";
import { config } from "../../config";
import { db } from "../../lib/supabase";
import { logger } from "../../lib/logger";
import { AppError, ConfigurationError } from "../../lib/errors";
import { rateLimit } from "../../lib/rateLimit";
import { createCallRequest } from "../calls";
import { getConsentState, optOutNumber } from "../consent";
import { getVoiceDefaults } from "../settings";
import type { IncomingSms, SmsProcessResult } from "./types";

function detectLanguage(text: string): SupportedLanguage {
  if (/[\u0980-\u09FF]/.test(text)) return "bn";
  if (/[A-Za-z]/.test(text)) return "en";
  return "bn";
}

async function updateSms(
  smsCommandId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await db().from("sms_commands").update(patch).eq("id", smsCommandId);
  if (error) throw error;
}

export async function validateSender(senderNumber: string): Promise<any | null> {
  const { data, error } = await db()
    .from("authorized_senders")
    .select("id,user_id,phone_number,is_active")
    .eq("phone_number", senderNumber)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

function rejected(
  incoming: IncomingSms,
  smsId: string | null,
  commandType: "CALL" | "STOP" | "UNKNOWN",
  reason: string,
): SmsProcessResult {
  return {
    accepted: false,
    duplicate: false,
    providerMessageId: incoming.providerMessageId,
    smsCommandId: smsId,
    callRequestId: null,
    commandType,
    reason,
  };
}

/**
 * Full inbound SMS workflow. Returns a provider-safe acknowledgement result.
 * Throws only for transient/internal failures so the gateway can retry.
 */
export async function processInboundSms(incoming: IncomingSms): Promise<SmsProcessResult> {
  const idempotencyKey = `sms:${incoming.provider}:${incoming.providerMessageId}`;
  const parsed = parseSmsCommand(incoming.text);
  const commandType: "CALL" | "STOP" | "UNKNOWN" =
    parsed.type === "CALL" ? "CALL" : parsed.type === "STOP" ? "STOP" : "UNKNOWN";

  const initialRecipient =
    parsed.type === "CALL"
      ? parsed.recipientE164
      : parsed.type === "STOP" && parsed.targetE164
        ? parsed.targetE164
        : null;

  const { data: inserted, error: insertError } = await db()
    .from("sms_commands")
    .insert({
      provider: incoming.provider,
      provider_message_id: incoming.providerMessageId,
      sender_number: incoming.senderNumber,
      recipient_number: initialRecipient,
      message: incoming.text,
      command_type: commandType,
      processing_status: "received",
      idempotency_key: idempotencyKey,
      raw_payload: incoming.raw,
      received_at: incoming.receivedAt,
    })
    .select("*")
    .single();

  let sms: any = inserted;

  if (insertError) {
    if (insertError.code !== "23505") throw insertError;

    const { data: existing, error: existingError } = await db()
      .from("sms_commands")
      .select("*")
      .eq("provider", incoming.provider)
      .eq("provider_message_id", incoming.providerMessageId)
      .maybeSingle();
    if (existingError) throw existingError;
    if (!existing) {
      const { data: byKey } = await db()
        .from("sms_commands")
        .select("*")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      sms = byKey;
    } else {
      sms = existing;
    }

    if (!sms) {
      throw new Error("Duplicate SMS detected but the existing record could not be loaded");
    }

    if (["received", "queued", "processing", "completed", "rejected"].includes(sms.processing_status)) {
      return {
        accepted: false,
        duplicate: true,
        providerMessageId: incoming.providerMessageId,
        smsCommandId: sms.id,
        callRequestId: null,
        commandType: sms.command_type,
        reason: "Duplicate provider message id",
      };
    }
    // A previously failed command may be retried by the provider. The call
    // idempotency key still guarantees at most one call is created.
    logger.info({ smsCommandId: sms.id }, "Retrying previously failed SMS command");
  }

  const smsId: string = sms.id;

  if (parsed.type === "INVALID") {
    await updateSms(smsId, {
      processing_status: "rejected",
      command_type: "UNKNOWN",
      error_message: parsed.reason,
      processed_at: new Date().toISOString(),
    });
    return rejected(incoming, smsId, "UNKNOWN", parsed.reason);
  }

  if (parsed.type === "STOP") {
    const target = parsed.targetE164 ?? incoming.senderNumber;
    const stopsSelf = target === incoming.senderNumber;

    if (!stopsSelf) {
      const stopSender = await validateSender(incoming.senderNumber);
      if (!stopSender) {
        const reason = "Only an authorized sender can opt out another number";
        await updateSms(smsId, {
          processing_status: "rejected",
          error_message: reason,
          processed_at: new Date().toISOString(),
        });
        logger.warn({ smsId, sender: incoming.senderNumber, target }, reason);
        return rejected(incoming, smsId, "STOP", reason);
      }
      await updateSms(smsId, { user_id: stopSender.user_id });
    }

    try {
      await optOutNumber({
        phone: target,
        source: `sms_stop:${incoming.provider}`,
        reason: "Recipient opted out via SMS STOP",
      });
      await updateSms(smsId, {
        processing_status: "completed",
        recipient_number: target,
        error_message: null,
        processed_at: new Date().toISOString(),
      });
      logger.info({ smsId, target }, "SMS STOP processed and number blocked");
      return {
        accepted: true,
        duplicate: false,
        providerMessageId: incoming.providerMessageId,
        smsCommandId: smsId,
        callRequestId: null,
        commandType: "STOP",
      };
    } catch (error) {
      logger.error({ err: error, smsId }, "Failed to process SMS STOP");
      throw error;
    }
  }

  const sender = await validateSender(incoming.senderNumber);
  if (!sender) {
    const reason = "Sender is not an authorized sender";
    await updateSms(smsId, {
      processing_status: "rejected",
      error_message: reason,
      processed_at: new Date().toISOString(),
    });
    logger.warn({ sender: incoming.senderNumber, smsId }, reason);
    return rejected(incoming, smsId, "CALL", reason);
  }

  await updateSms(smsId, {
    user_id: sender.user_id,
    recipient_number: parsed.recipientE164,
    command_type: "CALL",
  });

  const limit = await rateLimit(
    "sms-sender",
    incoming.senderNumber,
    config.sms.rateLimitPerHour,
    3600,
  );
  if (!limit.allowed) {
    const reason = `Sender rate limit exceeded. Try again in ${limit.retryAfter} seconds.`;
    await updateSms(smsId, {
      processing_status: "rejected",
      error_message: reason,
      processed_at: new Date().toISOString(),
    });
    return rejected(incoming, smsId, "CALL", reason);
  }

  const recipient = normalizeBdPhone(parsed.recipientE164);
  if (!recipient.ok) {
    await updateSms(smsId, {
      processing_status: "rejected",
      error_message: recipient.reason,
      processed_at: new Date().toISOString(),
    });
    return rejected(incoming, smsId, "CALL", recipient.reason);
  }

  // Duplicate CALL check by SMS command before doing any work.
  const { data: existingCall, error: existingCallError } = await db()
    .from("call_requests")
    .select("id")
    .eq("sms_command_id", smsId)
    .maybeSingle();
  if (existingCallError) throw existingCallError;
  if (existingCall) {
    await updateSms(smsId, {
      processing_status: "queued",
      error_message: null,
      processed_at: new Date().toISOString(),
    });
    return {
      accepted: true,
      duplicate: true,
      providerMessageId: incoming.providerMessageId,
      smsCommandId: smsId,
      callRequestId: existingCall.id,
      commandType: "CALL",
      reason: "A call already exists for this SMS command",
    };
  }

  const consent = await getConsentState(sender.user_id, recipient.e164);
  if (!consent.granted) {
    await updateSms(smsId, {
      processing_status: "rejected",
      error_message: consent.reason,
      processed_at: new Date().toISOString(),
    });
    logger.warn({ smsId, recipient: recipient.e164 }, consent.reason);
    return rejected(incoming, smsId, "CALL", consent.reason);
  }

  const language = detectLanguage(parsed.message);
  const voiceDefaults = await getVoiceDefaults();
  const voiceId = language === "en" ? voiceDefaults.en : voiceDefaults.bn;

  try {
    const result = await createCallRequest({
      userId: sender.user_id,
      recipientNumber: recipient.e164,
      message: parsed.message,
      language,
      voiceId,
      speed: voiceDefaults.speed,
      smsCommandId: smsId,
      requestedVia: "sms",
      idempotencyKey: `sms-call:${smsId}`,
      consentSource: consent.source ?? "contact_record",
    });

    await updateSms(smsId, {
      processing_status: "queued",
      error_message: null,
      processed_at: new Date().toISOString(),
    });

    logger.info(
      {
        smsId,
        callRequestId: result.call.id,
        recipient: recipient.e164,
        duplicate: result.duplicate,
      },
      "SMS CALL command accepted",
    );

    return {
      accepted: true,
      duplicate: result.duplicate,
      providerMessageId: incoming.providerMessageId,
      smsCommandId: smsId,
      callRequestId: result.call.id,
      commandType: "CALL",
    };
  } catch (error) {
    const reason = (error as Error)?.message ?? String(error);
    const isPolicy =
      error instanceof AppError && [400, 402, 403].includes(error.status);
    await updateSms(smsId, {
      processing_status: isPolicy ? "rejected" : "failed",
      error_message: reason.slice(0, 500),
      processed_at: new Date().toISOString(),
    });

    logger.error({ err: error, smsId, recipient: recipient.e164 }, "SMS CALL failed");

    if (isPolicy || error instanceof ConfigurationError) {
      return rejected(incoming, smsId, "CALL", reason);
    }

    // Unknown/transient database or provider failure: surface a 500 so the
    // gateway retries. The failed row may be reprocessed, but the call
    // idempotency key prevents duplicate calls.
    throw error;
  }
}
