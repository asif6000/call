import { Queue } from "bullmq";
import { config } from "../config";
import { getRedis } from "../lib/redis";
import { ConfigurationError } from "../lib/errors";
import { logger } from "../lib/logger";

export const CALL_QUEUE_NAME = "voicebridge-calls";

let queue: Queue | null = null;

function getQueue(): Queue {
  if (!queue) {
    const connection = getRedis();
    if (!connection) {
      throw new ConfigurationError(
        "Redis is not configured. Set REDIS_URL or use QUEUE_DRIVER=inline in development.",
      );
    }
    queue = new Queue(CALL_QUEUE_NAME, {
      connection: connection as any,
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 1000 },
      },
    });
  }
  return queue;
}

export async function enqueueCall(callRequestId: string): Promise<void> {
  if (config.queue.driver === "inline") {
    if (config.isProduction) {
      throw new ConfigurationError("Inline queue is disabled in production");
    }
    setImmediate(() => {
      import("../workers/processCall")
        .then((module) => module.processCall(callRequestId))
        .catch((error) => {
          logger.error(
            { err: error, callRequestId },
            "Inline call processing failed unexpectedly",
          );
        });
    });
    return;
  }

  const job = await getQueue().add(
    "process-call",
    { callRequestId },
    { jobId: callRequestId },
  );
  logger.info({ jobId: job.id, callRequestId }, "Call job enqueued");
}

export async function closeCallQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}
