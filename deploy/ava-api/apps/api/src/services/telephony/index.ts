import { config } from "../../config";
import type { TelephonyProvider } from "./types";
import { TwilioTelephonyProvider } from "./providers/twilio";
import { GenericTelephonyProvider } from "./providers/generic";
import { MockTelephonyProvider } from "./providers/mock";

let provider: TelephonyProvider | null = null;

export function getTelephonyProvider(): TelephonyProvider {
  if (provider) return provider;
  switch (config.telephony.provider) {
    case "twilio":
      provider = new TwilioTelephonyProvider();
      break;
    case "generic":
      provider = new GenericTelephonyProvider();
      break;
    default:
      provider = new MockTelephonyProvider();
  }
  return provider;
}

export function getTelephonyProviderByName(name: string): TelephonyProvider | null {
  const current = getTelephonyProvider();
  if (current.name === name) return current;
  return null;
}

export function resetTelephonyProvider(): void {
  provider = null;
}

export function telephonyWebhookUrl(): string {
  return `${config.publicApiUrl}/api/webhooks/telephony/${config.telephony.provider}`;
}

export * from "./types";
