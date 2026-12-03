import { db } from "../lib/supabase";
import { config } from "../config";
import { AppError, NotFoundError } from "../lib/errors";
import { recordAudit } from "../lib/audit";

export interface RecordingRow {
  id: string;
  call_request_id: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number | null;
  disclosed: boolean;
  created_at: string;
}

async function getRecordingForUser(
  recordingId: string,
  ownershipUserId: string | null,
): Promise<RecordingRow & { user_id: string }> {
  let query = db()
    .from("call_recordings")
    .select("*, call_requests!inner(id, user_id)")
    .eq("id", recordingId);
  if (ownershipUserId) query = query.eq("call_requests.user_id", ownershipUserId);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  if (!data) throw new NotFoundError("Recording");
  return data as any;
}

/** List recordings for authorized calls with short-lived signed playback URLs. */
export async function listRecordings(
  ownershipUserId: string | null,
  filters: { page: number; pageSize: number },
): Promise<{ items: any[]; total: number; page: number; pageSize: number }> {
  const from = (filters.page - 1) * filters.pageSize;
  const to = from + filters.pageSize - 1;

  let query = db()
    .from("call_recordings")
    .select("*, call_requests(recipient_number, status, created_at)", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, to);
  if (ownershipUserId) {
    query = query.eq("call_requests.user_id", ownershipUserId);
  }
  const { data, error, count } = await query;
  if (error) throw error;

  return {
    items: data ?? [],
    total: count ?? 0,
    page: filters.page,
    pageSize: filters.pageSize,
  };
}

/** Authorized, expiring playback URL. Never a public URL. */
export async function getRecordingPlaybackUrl(
  recordingId: string,
  ownershipUserId: string | null,
): Promise<{ url: string; expires_in_seconds: number; recording: RecordingRow }> {
  const recording = await getRecordingForUser(recordingId, ownershipUserId);
  const { data, error } = await db()
    .storage.from("call-recordings")
    .createSignedUrl(recording.storage_path, config.supabase.signedUrlTtl);
  if (error || !data?.signedUrl) {
    throw new AppError(502, "RECORDING_URL_FAILED", "Unable to create a secure recording URL");
  }
  return {
    url: data.signedUrl,
    expires_in_seconds: config.supabase.signedUrlTtl,
    recording,
  };
}

export async function deleteRecording(
  recordingId: string,
  ownershipUserId: string | null,
  userId: string,
): Promise<void> {
  const recording = await getRecordingForUser(recordingId, ownershipUserId);
  const { error: removeError } = await db()
    .storage.from("call-recordings")
    .remove([recording.storage_path]);
  if (removeError) {
    throw new AppError(502, "RECORDING_DELETE_FAILED", "Failed to delete recording file");
  }
  const { error } = await db().from("call_recordings").delete().eq("id", recordingId);
  if (error) throw error;
  await recordAudit({
    userId,
    action: "recording.delete",
    entityType: "call_recording",
    entityId: recordingId,
  });
}
