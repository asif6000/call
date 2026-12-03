import type { Request } from "express";

export interface IncomingSms {
  provider: string;
  providerMessageId: string;
  senderNumber: string;
  toNumber: string;
  text: string;
  receivedAt: string;
  raw: unknown;
}

export interface SmsProvider {
  readonly name: string;
  verifyWebhook(req: Request): boolean;
  receiveIncomingSMS(req: Request): IncomingSms;
  acknowledge(result: {
    providerMessageId: string;
    accepted: boolean;
    duplicate?: boolean;
    reason?: string;
  }): Record<string, unknown>;
}

export interface SmsProcessResult {
  accepted: boolean;
  duplicate: boolean;
  providerMessageId: string;
  smsCommandId: string | null;
  callRequestId: string | null;
  commandType: "CALL" | "STOP" | "UNKNOWN";
  reason?: string;
}
