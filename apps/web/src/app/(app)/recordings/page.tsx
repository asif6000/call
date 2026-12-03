"use client";

import { useState } from "react";
import { Disc3, Headphones, Loader2, PhoneCall, Trash2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import { formatDate } from "@/lib/utils";

interface RecordingItem {
  id: string;
  call_request_id: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number | null;
  disclosed: boolean;
  created_at: string;
  call_requests: {
    recipient_number: string;
    status: string;
    created_at: string;
  } | null;
}

interface PlaybackResponse {
  url: string;
  expires_in_seconds: number;
}

function formatSize(bytes: number | null): string {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function RecordingsPage() {
  const [page, setPage] = useState(1);
  const { data, loading, error, refetch } = useApi<{
    items: RecordingItem[];
    total: number;
    page: number;
    pageSize: number;
  }>(`/api/recordings?page=${page}&page_size=20`);

  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);
  const [playbackLoading, setPlaybackLoading] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RecordingItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function play(recording: RecordingItem) {
    setPlaybackLoading(recording.id);
    try {
      const result = await apiFetch<PlaybackResponse>(
        `/api/recordings/${recording.id}/playback`,
      );
      setPlaying({ id: recording.id, url: result.url });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setPlaybackLoading(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/recordings/${deleteTarget.id}`, { method: "DELETE" });
      toast.success("Recording deleted securely");
      setDeleteTarget(null);
      if (playing?.id === deleteTarget.id) setPlaying(null);
      await refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recordings"
        description="Call recordings stored in private storage. Playback uses authorized, expiring URLs — never public links."
      />

      <Card>
        <CardHeader className="gap-2">
          <CardTitle className="flex items-center gap-2">
            <Disc3 className="h-4 w-4 text-indigo-600" /> Stored recordings
            <Badge variant="outline" className="ml-1">
              {data?.total ?? 0}
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading && !data ? (
            <TableSkeleton />
          ) : error && !data ? (
            <ErrorState error={error} onRetry={refetch} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={PhoneCall}
              title="No recordings yet"
              description="Recordings appear here after recorded calls complete."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Recording</TableHead>
                    <TableHead>Recipient</TableHead>
                    <TableHead>Call status</TableHead>
                    <TableHead>Disclosed</TableHead>
                    <TableHead>Size</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((recording) => (
                    <TableRow key={recording.id}>
                      <TableCell className="font-mono text-xs">
                        {recording.id.slice(0, 8)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium">
                        {recording.call_requests?.recipient_number ?? "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {recording.call_requests?.status ?? "unknown"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {recording.disclosed ? (
                          <span className="flex items-center gap-1 text-xs text-emerald-700">
                            <ShieldCheck className="h-3.5 w-3.5" /> Disclosed
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Not disclosed</span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-600">
                        {formatSize(recording.size_bytes)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(recording.created_at)}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void play(recording)}
                            disabled={playbackLoading === recording.id}
                          >
                            {playbackLoading === recording.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Headphones className="h-4 w-4" />
                            )}
                            Play
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setDeleteTarget(recording)}
                            aria-label="Delete recording"
                          >
                            <Trash2 className="h-4 w-4 text-rose-600" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                onPageChange={setPage}
              />
            </>
          )}
        </CardContent>
      </Card>

      {playing ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Headphones className="h-4 w-4 text-indigo-500" /> Authorized playback
              <span className="font-mono text-xs font-normal text-muted-foreground">
                {playing.id.slice(0, 8)}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <audio controls src={playing.url} className="w-full" autoPlay />
            <p className="mt-2 text-[11px] text-muted-foreground">
              Signed URL expires automatically. Access is logged for audit.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this recording?"
        description="The recording file will be permanently removed from private storage. This action cannot be undone."
        confirmLabel="Delete recording"
        destructive
        loading={deleting}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
