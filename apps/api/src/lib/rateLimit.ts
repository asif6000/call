import { config } from "../config";
import { AppError } from "./errors";
import { getRedis } from "./redis";

interface MemoryBucket {
  count: number;
  resetAt: number;
}

const memoryBuckets = new Map<string, MemoryBucket>();

function memoryRateLimit(key: string, limit: number, windowSeconds: number) {
  const now = Date.now();
  const existing = memoryBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const bucket = { count: 1, resetAt: now + windowSeconds * 1000 };
    memoryBuckets.set(key, bucket);
    return { allowed: true, remaining: limit - 1, retryAfter: 0 };
  }
  existing.count += 1;
  const allowed = existing.count <= limit;
  return {
    allowed,
    remaining: Math.max(limit - existing.count, 0),
    retryAfter: allowed ? 0 : Math.ceil((existing.resetAt - now) / 1000),
  };
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfter: number;
}

/**
 * Fixed-window rate limit. Uses Redis when available. In production a Redis
 * failure rejects the request (fail closed) rather than allowing abuse.
 */
export async function rateLimit(
  scope: string,
  identifier: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const key = `ratelimit:${scope}:${identifier}`;
  const redis = getRedis();

  if (redis) {
    try {
      const pipeline = redis.pipeline();
      pipeline.incr(key);
      pipeline.ttl(key);
      const results = await pipeline.exec();
      const count = Number(results?.[0]?.[1] ?? 1);
      let ttl = Number(results?.[1]?.[1] ?? -1);
      if (ttl < 0) {
        await redis.expire(key, windowSeconds);
        ttl = windowSeconds;
      }
      const allowed = count <= limit;
      return {
        allowed,
        remaining: Math.max(limit - count, 0),
        retryAfter: allowed ? 0 : ttl,
      };
    } catch {
      if (config.isProduction) {
        throw new AppError(
          503,
          "RATE_LIMIT_UNAVAILABLE",
          "Rate limiting service is unavailable; request rejected",
        );
      }
    }
  }

  if (config.isProduction && config.queue.driver === "bullmq") {
    throw new AppError(
      503,
      "RATE_LIMIT_UNAVAILABLE",
      "Redis is required in production for rate limiting",
    );
  }

  return memoryRateLimit(key, limit, windowSeconds);
}

export function resetMemoryRateLimits(): void {
  memoryBuckets.clear();
}
