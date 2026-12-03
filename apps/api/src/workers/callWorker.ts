import { Worker, type Job } from "bullmq";
import { config, assertProductionSafety } from "../config";
import { getRedis } from "../lib/redis";
import { logger } from "../lib/logger";
import { CALL_QUEUE_NAME } from "../queues/callQueue";
import { processCall } from "./processCall";
import { startCampaignTickWorker } from "./campaignTick";

async function main() {
  assertProductionSafety();
  if (config.queue.driver !== "bullmq") {
    logger.info("QUEUE_DRIVER is not bullmq; worker exiting");
    return;
  }
  const connection = getRedis();
  if (!connection) {
    logger.error("REDIS_URL is required to run the call worker");
    process.exit(1);
  }

  const worker = new Worker(
    CALL_QUEUE_NAME,
    async (job: Job<{ callRequestId: string }>) => {
      logger.info({ jobId: job.id, callRequestId: job.data.callRequestId }, "Processing call job");
      await processCall(job.data.callRequestId);
    },
    {
      connection: connection as any,
      concurrency: config.queue.concurrency,
    },
  );

  worker.on("failed", (job, error) => {
    logger.error(
      { jobId: job?.id, callRequestId: job?.data?.callRequestId, err: error },
      "Call job failed",
    );
  });
  worker.on("completed", (job) => {
    logger.info({ jobId: job.id }, "Call job completed");
  });

  logger.info(
    { queue: CALL_QUEUE_NAME, concurrency: config.queue.concurrency },
    "Call worker started",
  );

  const campaignWorker = await startCampaignTickWorker();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down call worker");
    await worker.close();
    await campaignWorker?.close().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  logger.fatal({ err: error }, "Call worker failed to start");
  process.exit(1);
});
