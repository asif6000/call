import { Queue, Worker, type Job } from "bullmq";
import { config } from "../config";
import { getRedis } from "../lib/redis";
import { logger } from "../lib/logger";
import { runCampaignTick } from "../services/campaigns/dispatcher";

export const CAMPAIGN_TICK_QUEUE = "voicebridge-campaign-tick";
export const CAMPAIGN_TICK_JOB = "tick";

/**
 * Starts the repeatable campaign tick. The tick promotes scheduled campaigns,
 * enforces calling hours + concurrency, applies retry/backoff policy, and
 * completes finished campaigns.
 */
export async function startCampaignTickWorker(): Promise<Worker | null> {
  if (config.queue.driver !== "bullmq") return null;
  const connection = getRedis();
  if (!connection) {
    logger.error("REDIS_URL is required to run the campaign tick worker");
    return null;
  }

  const queue = new Queue(CAMPAIGN_TICK_QUEUE, { connection: connection as any });
  await queue.add(
    CAMPAIGN_TICK_JOB,
    {},
    {
      repeat: { every: 60_000 },
      jobId: `${CAMPAIGN_TICK_JOB}-every-minute`,
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 100 },
    },
  );

  const worker = new Worker(
    CAMPAIGN_TICK_QUEUE,
    async (_job: Job) => {
      const result = await runCampaignTick();
      if (
        result.dispatched > 0 ||
        result.promotedToRunning.length > 0 ||
        result.completedCampaigns.length > 0
      ) {
        logger.info({ ...result }, "Campaign tick completed");
      }
    },
    { connection: connection as any, concurrency: 1 },
  );

  worker.on("failed", (_job, error) => {
    logger.error({ err: error }, "Campaign tick failed");
  });

  logger.info("Campaign tick worker started (every 60s)");
  return worker;
}
