import type { Request } from "express";
import type { CallStatus } from "@voicebridge/shared";

export interface CreateOutboundCallInput {
  to: string;
  audioUrl: string;
  callRequestId: string;
  webhookUrl: string;
  fromNumber?: string;
}

export interface CreateOutboundCallResult {
  providerCallId: string;
  status: CallStatus;
  raw?: unknown;
}

export interface TelephonyWebhookEvent {
  eventId: string;
  eventType: string;
  providerCallId: string;
  callRequestId: string | null;
  status: CallStatus;
  durationSeconds: number | null;
  cost: number | null;
  currency: string | null;
  failureReason: string | null;
  occurredAt: string | null;
  raw: unknown;
}

export interface TelephonyProvider {
  readonly name: string;
  isConfigured(): boolean;
  createCall(input: CreateOutboundCallInput): Promise<CreateOutboundCallResult>;
  getCallStatus(providerCallId: string): Promise<{ status: CallStatus; raw?: unknown }>;
  terminateCall(providerCallId: string): Promise<void>;
  verifyWebhook(req: Request): boolean;
  parseWebhook(req: Request): TelephonyWebhookEvent;
}

export const TELEPHONY_STATUS_MAP: Record<string, CallStatus> = {
  queued: "queued",
  initiated: "processing",
  processing: "processing",
  ringing: "ringing",
  "in-progress": "answered",
  "in_progress": "answered",
  answered: "answered",
  "call-answered": "answered",
  completed: "completed",
  complete: "completed",
  busy: "busy",
  "no-answer": "no_answer",
  no_answer: "no_answer",
  "no-answer-timeout": "no_answer",
  failed: "failed",
  cancel: "cancelled",
  canceled: "cancelled",
  cancelled: "cancelled",
};

export function mapTelephonyStatus(
  providerStatus: string | undefined | null,
): CallStatus {
  if (!providerStatus) return "processing";
  const normalized = providerStatus.trim().toLowerCase();
  return TELEPHONY_STATUS_MAP[normalized] ?? "processing";
}

export function parseCost(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace(/[^0-9.\-]/g, ""));
  if (!Number.isFinite(parsed)) return null;
  return Math.abs(parsed);
}

export function parseDuration(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed);
}
