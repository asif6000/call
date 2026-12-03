import { createApp } from "./app";
import { assertProductionSafety, config } from "./config";
import { logger } from "./lib/logger";
import { closeRedis } from "./lib/redis";
import { closeCallQueue } from "./queues/callQueue";
import { attachMediaBridge } from "./services/voice/mediaBridge";
import { runCampaignTick, campaignTickIntervalMs } from "./services/campaigns/dispatcher";

async function main() {
  assertProductionSafety();
  if (!config.supabase.configured) {
    logger.warn(
      "Supabase is not configured. API will return configuration errors for data routes.",
    );
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    // Realtime speech-to-speech media bridge (telephony <-> OpenAI Realtime).
    attachMediaBridge(server);
    if (!config.providers.voice.configured) {
      logger.warn(
        { missing: config.providers.voice.missing },
        "Realtime voice provider is not configured; scripted-audio calls only",
      );
    }
    logger.info(
      {
        port: config.port,
        env: config.env,
        queue: config.queue.driver,
        providers: {
          sms: config.providers.sms.provider,
          tts: config.providers.tts.provider,
          telephony: config.providers.telephony.provider,
          voice: config.providers.voice.provider,
        },
      },
      `VoiceBridge API listening on ${config.publicApiUrl}`,
    );
  });

  // Development: with the inline queue driver a small in-process dispatcher
  // keeps campaigns moving without Redis/BullMQ.
  let campaignTimer: NodeJS.Timeout | null = null;
  if (config.queue.driver === "inline" && !config.isProduction) {
    campaignTimer = setInterval(() => {
      runCampaignTick().catch((error) =>
        logger.error({ err: error }, "Inline campaign tick failed"),
      );
    }, campaignTickIntervalMs());
    campaignTimer.unref?.();
  }

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down API");
    server.close(async () => {
      if (campaignTimer) clearInterval(campaignTimer);
      await closeCallQueue().catch(() => undefined);
      await closeRedis().catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason }, "Unhandled promise rejection");
  });
}

main().catch((error) => {
  logger.fatal({ err: error }, "API failed to start");
  process.exit(1);
});
