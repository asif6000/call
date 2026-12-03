import type { Request } from "express";
import { db } from "./supabase";
import { logger } from "./logger";

export interface AuditInput {
  userId: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  request?: Request;
}

export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    const forwarded = input.request?.headers["x-forwarded-for"];
    const ip =
      (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim() ??
      input.request?.socket.remoteAddress ??
      null;

    await db().from("audit_logs").insert({
      user_id: input.userId,
      action: input.action,
      entity_type: input.entityType ?? null,
      entity_id: input.entityId ?? null,
      metadata: input.metadata ?? null,
      ip_address: ip,
    });
  } catch (error) {
    logger.warn({ err: error, action: input.action }, "Failed to write audit log");
  }
}

export function clientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return value?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
}
