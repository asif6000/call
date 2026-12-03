import { Router } from "express";
import { asyncHandler } from "../middleware/errorHandler";
import { config } from "../config";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";
import { runCampaignTick } from "../services/campaigns/dispatcher";
import { recordAudit } from "../lib/audit";

export const internalRouter = Router();

/**
 * Cron-driven campaign dispatch tick for hosts without a persistent worker
 * process (e.g. cPanel/Passenger). Configure a cPanel cron job:
 *
 *   * * * * * curl -fsS -X POST -H "x-tick-secret: $TICK_SECRET" \\
 *     https://your-domain/api/internal/tick >/dev/null
 *
 * Auth: the exact value of TICK_SECRET must be sent in the x-tick-secret header.
 */
internalRouter.post(
  "/internal/tick",
  asyncHandler(async (req, res) => {
    if (!config.tickSecret) {
      throw new AppError(503, "NOT_CONFIGURED", "TICK_SECRET is not configured");
    }
    const provided = req.header("x-tick-secret");
    if (provided !== config.tickSecret) {
      logger.warn({ ip: req.socket.remoteAddress }, "Rejected campaign tick with invalid secret");
      throw new AppError(401, "INVALID_TICK_SECRET", "Invalid tick secret");
    }

    const result = await runCampaignTick();
    void recordAudit({
      userId: null,
      action: "campaign.tick",
      entityType: "campaign",
      metadata: {
        dispatched: result.dispatched,
        promoted: result.promotedToRunning.length,
        completed: result.completedCampaigns.length,
      },
      request: req,
    });
    res.json({ ok: true, ...result });
  }),
);
