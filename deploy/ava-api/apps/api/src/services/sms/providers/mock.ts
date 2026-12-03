import { config } from "../../../config";
import { ConfigurationError } from "../../../lib/errors";
import { GenericSmsProvider } from "./generic";

/**
 * Development inbound SMS provider. Accepts unsigned webhooks only outside
 * production and never represents that a real SMS was received.
 */
export class MockSmsProvider extends GenericSmsProvider {
  override readonly name: string = "mock";

  override verifyWebhook(req: Parameters<GenericSmsProvider["verifyWebhook"]>[0]): boolean {
    if (config.isProduction) {
      throw new ConfigurationError("Mock SMS provider is disabled in production");
    }
    if (!config.sms.allowUnsigned) {
      return super.verifyWebhook(req);
    }
    return true;
  }

  override acknowledge(result: {
    providerMessageId: string;
    accepted: boolean;
    duplicate?: boolean;
    reason?: string;
  }): Record<string, unknown> {
    return {
      ...super.acknowledge(result),
      provider: "mock",
      mock: true,
    };
  }
}
