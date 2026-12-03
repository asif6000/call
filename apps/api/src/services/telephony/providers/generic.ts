import type { Request } from "express";
import { config } from "../../../config";
import {
  ConfigurationError,
  ProviderError,
  ValidationError,
} from "../../../lib/errors";
import { verifyHmacSignature } from "../../../lib/signature";
import type {
  CreateOutboundCallInput,
  CreateOutboundCallResult,
  TelephonyProvider,
  TelephonyWebhookEvent,
} from "../types";
import { mapTelephonyStatus, parseCost, parseDuration } from "../types";

/**
 * Generic CPaaS adapter contract:
 *   POST {TELEPHONY_API_URL}
 *   Authorization: Bearer {TELEPHONY_API_KEY}
 *   JSON: { to, from, audio_url, call_request_id, status_callback_url, webhook_url }
 *   Response: { id | call_id, status? }
 *   POST {TELEPHONY_API_URL}/{call_id}/terminate
 *   GET  {TELEPHONY_API_URL}/{call_id}
 *   Webhook: JSON (see parseWebhook), HMAC SHA-256 header
 *            x-telephony-signature over `${timestamp}.${rawBody}`.
 */
export class GenericTelephonyProvider implements TelephonyProvider {
  readonly name = "generic";

  isConfigured(): boolean {
    return Boolean(
      config.telephony.apiUrl &&
        config.telephony.apiKey &&
        config.telephony.fromNumber &&
        config.telephony.webhookSecret,
    );
  }

  private assertConfigured() {
    if (!this.isConfigured()) {
      throw new ConfigurationError(
        "Generic telephony is not configured. Set TELEPHONY_API_URL, TELEPHONY_API_KEY, TELEPHONY_FROM_NUMBER and TELEPHONY_WEBHOOK_SECRET.",
      );
    }
  }

  async createCall(input: CreateOutboundCallInput): Promise<CreateOutboundCallResult> {
    this.assertConfigured();
    const response = await fetch(config.telephony.apiUrl!, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.telephony.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: input.to,
        from: input.fromNumber ?? config.telephony.fromNumber,
        audio_url: input.audioUrl,
        call_request_id: input.callRequestId,
        status_callback_url: input.webhookUrl,
        webhook_url: input.webhookUrl,
      }),
      signal: AbortSignal.timeout(30_000),
    });

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new ProviderError(
        `Telephony provider call creation failed (HTTP ${response.status})`,
        payload,
      );
    }
    const providerCallId = String(payload.id ?? payload.call_id ?? "");
    if (!providerCallId) {
      throw new ProviderError("Telephony provider response is missing call id", payload);
    }
    return {
      providerCallId,
      status: mapTelephonyStatus(
        payload.status ? String(payload.status) : "queued",
      ),
      raw: payload,
    };
  }

  async getCallStatus(providerCallId: string) {
    this.assertConfigured();
    const response = await fetch(
      `${config.telephony.apiUrl!.replace(/\/$/, "")}/${encodeURIComponent(providerCallId)}`,
      {
        headers: { Authorization: `Bearer ${config.telephony.apiKey}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) {
      throw new ProviderError(`Telephony status lookup failed (HTTP ${response.status})`);
    }
    const payload = (await response.json()) as Record<string, unknown>;
    return {
      status: mapTelephonyStatus(payload.status ? String(payload.status) : null),
      raw: payload,
    };
  }

  async terminateCall(providerCallId: string): Promise<void> {
    this.assertConfigured();
    const response = await fetch(
      `${config.telephony.apiUrl!.replace(/\/$/, "")}/${encodeURIComponent(providerCallId)}/terminate`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.telephony.apiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) {
      throw new ProviderError(
        `Telephony call termination failed (HTTP ${response.status})`,
      );
    }
  }

  verifyWebhook(req: Request): boolean {
    if (!config.telephony.webhookSecret) return false;
    return verifyHmacSignature({
      secret: config.telephony.webhookSecret,
      signatureHeader: req.headers["x-telephony-signature"] as string | undefined,
      timestampHeader: req.headers["x-telephony-timestamp"] as string | undefined,
      rawBody: req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {})),
      maxAgeSeconds: config.rateLimit.webhookMaxAgeSeconds,
    });
  }

  parseWebhook(req: Request): TelephonyWebhookEvent {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const providerCallId = String(body.call_id ?? body.id ?? "");
    const rawStatus = String(body.status ?? "");
    if (!providerCallId || !rawStatus) {
      throw new ValidationError("Telephony webhook is missing call_id/status");
    }
    const mapped = mapTelephonyStatus(rawStatus);
    if (mapped === "processing" && !["processing", "initiated"].includes(rawStatus.toLowerCase())) {
      throw new ValidationError(`Unknown telephony status: ${rawStatus}`);
    }
    return {
      eventId: String(
        body.event_id ??
          `${providerCallId}:${rawStatus}:${body.timestamp ?? Date.now()}`,
      ),
      eventType: String(body.event_type ?? rawStatus),
      providerCallId,
      callRequestId:
        (typeof req.query.call === "string" ? req.query.call : null) ??
        (body.call_request_id ? String(body.call_request_id) : null),
      status: mapped,
      durationSeconds: parseDuration(body.duration_seconds ?? body.duration),
      cost: parseCost(body.cost ?? body.price),
      currency: body.currency ? String(body.currency) : null,
      failureReason: body.failure_reason ? String(body.failure_reason) : null,
      occurredAt: body.timestamp ? String(body.timestamp) : null,
      raw: body,
    };
  }
}
