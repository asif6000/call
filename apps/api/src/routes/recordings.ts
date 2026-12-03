import { Router } from "express";
import { requireAuth, getAuth, ownerScope } from "../middleware/auth";
import { asyncHandler } from "../middleware/errorHandler";
import { config } from "../config";
import {
  deleteRecording,
  getRecordingPlaybackUrl,
  listRecordings,
} from "../services/recordings";
import { recordAudit } from "../lib/audit";

export const recordingsRouter = Router();

recordingsRouter.get(
  "/recordings",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const page = Math.max(Number(req.query.page ?? 1) || 1, 1);
    const pageSize = Math.min(
      Math.max(Number(req.query.page_size ?? req.query.pageSize ?? 20) || 20, 1),
      100,
    );
    const result = await listRecordings(scope, { page, pageSize });
    res.json(result);
  }),
);

recordingsRouter.get(
  "/recordings/:id/playback",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = ownerScope(req);
    const playback = await getRecordingPlaybackUrl(req.params.id, scope);
    await recordAudit({
      userId: getAuth(req).userId,
      action: "recording.playback",
      entityType: "call_recording",
      entityId: req.params.id,
      request: req,
    });
    res.json({
      url: playback.url,
      expires_in_seconds: config.supabase.signedUrlTtl,
      recording: playback.recording,
    });
  }),
);

recordingsRouter.delete(
  "/recordings/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const auth = getAuth(req);
    const scope = ownerScope(req);
    await deleteRecording(req.params.id, scope, auth.userId);
    res.json({ ok: true });
  }),
);
