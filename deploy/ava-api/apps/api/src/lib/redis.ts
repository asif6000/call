import Redis from "ioredis";
import { config } from "../config";
import { logger } from "./logger";

let client: Redis | null = null;
let unavailable = false;

export function getRedis(): Redis | null {
  if (unavailable || !config.queue.redisUrl) return null;
  if (!client) {
    client = new Redis(config.queue.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
      lazyConnect: false,
    });
    client.on("error", (error) => {
      logger.warn({ err: error.message }, "Redis connection error");
    });
  }
  return client;
}

export async function redisPing(): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return false;
  try {
    const result = await redis.ping();
    return result === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  if (client) {
    await client.quit().catch(() => undefined);
    client = null;
  }
}

export function markRedisUnavailable(): void {
  unavailable = true;
}
