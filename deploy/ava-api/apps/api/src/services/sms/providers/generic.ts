import type { Request } from "express";
import { normalizeBdPhone } from "@voicebridge/shared";
import { config } from "../../../config";
import {
  ConfigurationError,
  ValidationError,
} from "../../../lib/errors";
import { verifyHmacSignature } from "../../../lib/signature";
import type { IncomingSms, SmsProvider } from "../types";

function pick(body: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = body[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
    if (typeof value === "number") return String(value);
  }
  return null;
}

/**
 * Generic inbound SMS gateway contract. The webhook must send JSON:
 * { id, from, to, text, timestamp }
 * Common aliases (message_id, sender, message, etc.) are accepted.
 * Signature: x-sms-signature = HMAC-SHA256(secret, `${timestamp}.${rawBody}`)
 * with x-sms-timestamp in seconds or milliseconds.
 */
export class GenericSmsProvider implements SmsProvider {
  readonly name: string = "generic";

  verifyWebhook(req: Request): boolean {
    if (!config.sms.webhookSecret) {
      throw new ConfigurationError("SMS_WEBHOOK_SECRET is not configured");
    }
    return verifyHmacSignature({
      secret: config.sms.webhookSecret,
      signatureHeader: req.headers["x-sms-signature"] as string | undefined,
      timestampHeader: req.headers["x-sms-timestamp"] as string | undefined,
      rawBody: req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {})),
      maxAgeSeconds: config.rateLimit.webhookMaxAgeSeconds,
    });
  }

  receiveIncomingSMS(req: Request): IncomingSms {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nested =
      body.data && typeof body.data === "object"
        ? (body.data as Record<string, unknown>)
        : body;

    const providerMessageId = pick(nested, [
      "message_id",
      "messageId",
      "sms_id",
      "id",
      "uuid",
    ]);
    const fromRaw = pick(nested, [
      "from",
      "sender",
      "source",
      "msisdn",
      "source_number",
    ]);
    const toRaw = pick(nested, [
      "to",
      "recipient",
      "destination",
      "destination_number",
    ]);
    const text = pick(nested, ["text", "message", "body", "content"]);
    const timestamp = pick(nested, [
      "timestamp",
      "received_at",
      "receivedAt",
      "date",
    ]);

    if (!providerMessageId) {
      throw new ValidationError("SMS webhook is missing a provider message id");
    }
    if (providerMessageId.length > 200) {
      throw new ValidationError("SMS provider message id is too long");
    }
    if (!fromRaw) throw new ValidationError("SMS webhook is missing sender number");
    if (!text) throw new ValidationError("SMS webhook is missing message text");
    if (text.length > 5000) throw new ValidationError("SMS body is too large");

    const from = normalizeBdPhone(fromRaw);
    if (!from.ok) {
      throw new ValidationError(`Invalid SMS sender number: ${from.reason}`);
    }

    let receivedAt = new Date().toISOString();
    if (timestamp) {
      const parsed = /^\d+$/.test(timestamp)
        ? new Date(Number(timestamp) * (timestamp.length <= 10 ? 1000 : 1))
        : new Date(timestamp);
      if (!Number.isNaN(parsed.getTime())) receivedAt = parsed.toISOString();
    }

    let toNumber = toRaw ?? "";
    const to = normalizeBdPhone(toRaw ?? "");
    if (to.ok) toNumber = to.e164;

    return {
      provider: this.name,
      providerMessageId,
      senderNumber: from.e164,
      toNumber,
      text,
      receivedAt,
      raw: body,
    };
  }

  acknowledge(result: {
    providerMessageId: string;
    accepted: boolean;
    duplicate?: boolean;
    reason?: string;
  }): Record<string, unknown> {
    return {
      status: "ok",
      provider: "generic",
      provider_message_id: result.providerMessageId,
      accepted: result.accepted,
      duplicate: result.duplicate ?? false,
      ...(result.reason ? { reason: result.reason } : {}),
    };
  }
}
