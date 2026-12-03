import crypto from "node:crypto";
import type { Request } from "express";
import { config } from "../../../config";
import { ConfigurationError, ValidationError } from "../../../lib/errors";
import { verifyHmacSignature } from "../../../lib/signature";
import type {
  CreateOutboundCallInput,
  CreateOutboundCallResult,
  TelephonyProvider,
  TelephonyWebhookEvent,
} from "../types";
import { mapTelephonyStatus, parseCost, parseDuration } from "../types";

export interface MockCallState {
  id: string;
  to: string;
  audioUrl: string;
  callRequestId: string;
  status: string;
  createdAt: string;
}

const mockCalls = new Map<string, MockCallState>();

export class MockTelephonyProvider implements TelephonyProvider {
  readonly name = "mock";

  isConfigured(): boolean {
    return !config.isProduction;
  }

  async createCall(input: CreateOutboundCallInput): Promise<CreateOutboundCallResult> {
    if (!this.isConfigured()) {
      throw new ConfigurationError("Mock telephony is disabled in production");
    }
    const id = `mock_${crypto.randomUUID()}`;
    mockCalls.set(id, {
      id,
      to: input.to,
      audioUrl: input.audioUrl,
      callRequestId: input.callRequestId,
      status: "ringing",
      createdAt: new Date().toISOString(),
    });
    return { providerCallId: id, status: "ringing", raw: { mock: true } };
  }

  async getCallStatus(providerCallId: string) {
    const call = mockCalls.get(providerCallId);
    return { status: mapTelephonyStatus(call?.status ?? "ringing"), raw: call };
  }

  async terminateCall(providerCallId: string): Promise<void> {
    const call = mockCalls.get(providerCallId);
    if (call) call.status = "cancelled";
  }

  verifyWebhook(req: Request): boolean {
    if (!this.isConfigured()) return false;
    if (!config.telephony.webhookSecret) return true;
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
    const providerCallId = String(body.call_id ?? body.CallSid ?? body.id ?? "");
    const statusRaw = String(body.status ?? body.CallStatus ?? "");
    if (!providerCallId) throw new ValidationError("Missing mock call_id");
    const status = mapTelephonyStatus(statusRaw);
    if (status === "processing" && statusRaw.toLowerCase() !== "processing") {
      throw new ValidationError(`Unknown mock call status: ${statusRaw}`);
    }
    return {
      eventId: String(
        body.event_id ??
          `${providerCallId}:${statusRaw}:${body.timestamp ?? Date.now()}`,
      ),
      eventType: statusRaw,
      providerCallId,
      callRequestId:
        (typeof req.query.call === "string" ? req.query.call : null) ??
        (body.call_request_id ? String(body.call_request_id) : null),
      status,
      durationSeconds: parseDuration(body.duration_seconds ?? body.duration),
      cost: parseCost(body.cost),
      currency: body.currency ? String(body.currency) : null,
      failureReason: body.failure_reason ? String(body.failure_reason) : null,
      occurredAt: body.timestamp ? String(body.timestamp) : null,
      raw: body,
    };
  }
}

export function getMockCalls(): MockCallState[] {
  return Array.from(mockCalls.values());
}
