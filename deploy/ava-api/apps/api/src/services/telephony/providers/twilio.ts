import type { Request } from "express";
import { config } from "../../../config";
import {
  ConfigurationError,
  ProviderError,
  ValidationError,
} from "../../../lib/errors";
import { signPayload, verifyTwilioSignature } from "../../../lib/signature";
import type {
  CreateOutboundCallInput,
  CreateOutboundCallResult,
  TelephonyProvider,
  TelephonyWebhookEvent,
} from "../types";
import { mapTelephonyStatus, parseCost, parseDuration } from "../types";

function authHeader(): string {
  const sid = config.telephony.accountSid!;
  const token = config.telephony.apiKey!;
  return `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`;
}

function apiBase(): string {
  return `https://api.twilio.com/2010-04-01/Accounts/${config.telephony.accountSid}`;
}

function formBody(values: Record<string, string | string[]>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      value.forEach((item) => params.append(key, item));
    } else {
      params.append(key, value);
    }
  }
  return params.toString();
}

export class TwilioTelephonyProvider implements TelephonyProvider {
  readonly name = "twilio";

  isConfigured(): boolean {
    return Boolean(
      config.telephony.accountSid &&
        config.telephony.apiKey &&
        config.telephony.fromNumber &&
        config.telephony.webhookSecret,
    );
  }

  private assertConfigured() {
    if (!this.isConfigured()) {
      throw new ConfigurationError(
        "Twilio is not configured. Set TELEPHONY_ACCOUNT_SID, TELEPHONY_API_KEY (auth token), TELEPHONY_FROM_NUMBER and TELEPHONY_WEBHOOK_SECRET.",
      );
    }
  }

  private twimlUrl(callRequestId: string): string {
    const token = signPayload(
      config.telephony.webhookSecret!,
      `call:${callRequestId}`,
    );
    return `${config.publicApiUrl}/api/webhooks/telephony/twilio/voice?call=${encodeURIComponent(
      callRequestId,
    )}&token=${encodeURIComponent(token)}`;
  }

  async createCall(input: CreateOutboundCallInput): Promise<CreateOutboundCallResult> {
    this.assertConfigured();
    const audioToken = signPayload(
      config.telephony.webhookSecret!,
      `audio:${input.callRequestId}`,
    );
    const voiceUrl = `${this.twimlUrl(input.callRequestId)}&audio_token=${encodeURIComponent(audioToken)}`;
    const statusUrl = `${input.webhookUrl}?call=${encodeURIComponent(input.callRequestId)}`;

    const body = formBody({
      To: input.to,
      From: input.fromNumber ?? config.telephony.fromNumber!,
      Url: voiceUrl,
      StatusCallback: statusUrl,
      StatusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
      Timeout: "30",
    });

    const response = await fetch(`${apiBase()}/Calls.json`, {
      method: "POST",
      headers: {
        Authorization: authHeader(),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(30_000),
    });

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      throw new ProviderError(
        `Twilio call creation failed (HTTP ${response.status})`,
        payload,
      );
    }
    const sid = payload.sid ? String(payload.sid) : "";
    if (!sid) {
      throw new ProviderError("Twilio response did not include a call SID", payload);
    }

    return {
      providerCallId: sid,
      status: mapTelephonyStatus(
        payload.status ? String(payload.status) : "queued",
      ),
      raw: payload,
    };
  }

  async getCallStatus(providerCallId: string) {
    this.assertConfigured();
    const response = await fetch(`${apiBase()}/Calls/${providerCallId}.json`, {
      headers: { Authorization: authHeader() },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new ProviderError(`Twilio call lookup failed (HTTP ${response.status})`);
    }
    const payload = (await response.json()) as Record<string, unknown>;
    return {
      status: mapTelephonyStatus(payload.status ? String(payload.status) : null),
      raw: payload,
    };
  }

  async terminateCall(providerCallId: string): Promise<void> {
    this.assertConfigured();
    const response = await fetch(`${apiBase()}/Calls/${providerCallId}.json`, {
      method: "POST",
      headers: {
        Authorization: authHeader(),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ Status: "completed" }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      throw new ProviderError(`Twilio call termination failed (HTTP ${response.status})`);
    }
  }

  verifyWebhook(req: Request): boolean {
    if (!config.telephony.webhookSecret) return false;
    const url = `${config.publicApiUrl}${req.originalUrl}`;
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.body ?? {})) {
      if (typeof value === "string") params[key] = value;
    }
    return verifyTwilioSignature(
      config.telephony.webhookSecret,
      url,
      params,
      req.headers["x-twilio-signature"] as string | undefined,
    );
  }

  parseWebhook(req: Request): TelephonyWebhookEvent {
    const body = (req.body ?? {}) as Record<string, string>;
    const providerCallId = body.CallSid;
    const rawStatus = body.CallStatus;
    if (!providerCallId || !rawStatus) {
      throw new ValidationError("Twilio webhook is missing CallSid/CallStatus");
    }
    const status = mapTelephonyStatus(rawStatus);
    return {
      eventId: `${providerCallId}:${rawStatus}`,
      eventType: rawStatus,
      providerCallId,
      callRequestId:
        typeof req.query.call === "string" ? req.query.call : null,
      status,
      durationSeconds: parseDuration(body.CallDuration),
      cost: parseCost(body.Price),
      currency: body.PriceUnit ?? null,
      failureReason: body.ErrorMessage ?? body.ErrorCode ?? null,
      occurredAt: null,
      raw: body,
    };
  }
}
