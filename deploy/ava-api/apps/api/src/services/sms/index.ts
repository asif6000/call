import type { Request } from "express";
import { config } from "../../config";
import { ConfigurationError } from "../../lib/errors";
import type { SmsProvider } from "./types";
import { GenericSmsProvider } from "./providers/generic";
import { MockSmsProvider } from "./providers/mock";

let provider: SmsProvider | null = null;

export function getSmsProvider(): SmsProvider {
  if (!provider) {
    provider =
      config.sms.provider === "mock" ? new MockSmsProvider() : new GenericSmsProvider();
  }
  return provider;
}

export function verifySMSWebhook(req: Request): boolean {
  return getSmsProvider().verifyWebhook(req);
}

export function receiveIncomingSMS(req: Request) {
  return getSmsProvider().receiveIncomingSMS(req);
}

export function acknowledgeCommand(result: {
  providerMessageId: string;
  accepted: boolean;
  duplicate?: boolean;
  reason?: string;
}) {
  return getSmsProvider().acknowledge(result);
}

export function assertSmsConfigured(): void {
  if (config.sms.provider === "mock") {
    if (config.isProduction) {
      throw new ConfigurationError("Mock SMS provider is disabled in production");
    }
    return;
  }
  if (!config.sms.webhookSecret) {
    throw new ConfigurationError("SMS_WEBHOOK_SECRET is not configured");
  }
}

export function resetSmsProvider(): void {
  provider = null;
}

export * from "./types";
export { parseSmsCommand } from "@voicebridge/shared";
