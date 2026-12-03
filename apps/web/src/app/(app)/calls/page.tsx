"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import Link from "next/link";
import {
  CalendarDays,
  ChevronRight,
  Filter,
  Headphones,
  History,
  Loader2,
  PhoneCall,
  RotateCcw,
  Search,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StatusBadge } from "@/components/status-badge";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import type { CallRow, MeResponse, Paginated } from "@/lib/types";
import {
  formatCurrency,
  formatDate,
  formatDuration,
  titleCase,
  truncate,
} from "@/lib/utils";

const STATUS_OPTIONS = [
  "",
  "queued",
  "processing",
  "ringing",
  "answered",
  "completed",
  "busy",
  "no_answer",
  "failed",
  "cancelled",
];

export default function CallsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const me = useApi<MeResponse>("/api/me");
  const currency = me.data?.wallet.currency ?? "USD";

  const path = useMemo(() => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: "20",
    });
    if (status) params.set("status", status);
    if (search.trim()) params.set("search", search.trim());
    if (from) params.set("from", `${from}T00:00:00.000Z`);
    if (to) params.set("to", `${to}T23:59:59.999Z`);
    return `/api/calls?${params.toString()}`;
  }, [page, status, search, from, to]);

  const { data, loading, error, refetch } = useApi<Paginated<CallRow>>(path);

  const [selected, setSelected] = useState<CallRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const openedHighlight = useRef(false);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);

  async function openDetails(id: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setSelected(null);
    setRecordingUrl(null);
    try {
      const call = await apiFetch<CallRow>(`/api/calls/${id}`);
      setSelected(call);
    } catch (err) {
      toast.error((err as Error).message);
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  async function loadRecording(recordingId: string) {
    try {
      const result = await apiFetch<{ url: string }>(
        `/api/recordings/${recordingId}/playback`,
      );
      setRecordingUrl(result.url);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  useEffect(() => {
    if (openedHighlight.current || !data) return;
    const params = new URLSearchParams(window.location.search);
    const highlight = params.get("highlight");
    if (highlight) {
      openedHighlight.current = true;
      void openDetails(highlight);
    }
  }, [data]);

  async function confirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await apiFetch(`/api/calls/${cancelTarget}/cancel`, { method: "POST" });
      toast.success("Call cancelled and wallet reserve released");
      setCancelTarget(null);
      await refetch();
      if (selected?.id === cancelTarget) {
        await openDetails(cancelTarget);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCancelling(false);
    }
  }

  function resetFilters() {
    setStatus("");
    setSearch("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  const canCancel =
    selected && ["queued", "processing", "ringing"].includes(selected.status);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Call History"
        description="Every outbound AI voice call, provider status, duration and actual cost."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setShowFilters((value) => !value)}>
              <Filter className="h-4 w-4" /> Filters
            </Button>
            <Button size="sm" asChild>
              <Link href="/make-call">
                <PhoneCall className="h-4 w-4" /> Make Call
              </Link>
            </Button>
          </>
        }
      />

      <Card>
        <CardHeader className="gap-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <CardTitle className="flex items-center gap-2">
              <History className="h-4 w-4 text-indigo-500" /> Call records
            </CardTitle>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Search number or message"
                  className="pl-9 sm:w-72"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
                className="sm:w-40"
              >
                {STATUS_OPTIONS.map((item) => (
                  <option key={item || "all"} value={item}>
                    {item ? titleCase(item) : "All statuses"}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {showFilters ? (
            <div className="grid gap-3 rounded-lg border bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto]">
              <div className="space-y-1">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <CalendarDays className="h-3.5 w-3.5" /> From date
                </label>
                <Input
                  type="date"
                  value={from}
                  onChange={(event) => {
                    setFrom(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div className="space-y-1">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <CalendarDays className="h-3.5 w-3.5" /> To date
                </label>
                <Input
                  type="date"
                  value={to}
                  onChange={(event) => {
                    setTo(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Button variant="ghost" onClick={resetFilters} className="self-end">
                <RotateCcw className="h-4 w-4" /> Reset
              </Button>
            </div>
          ) : null}
        </CardHeader>

        <CardContent className="p-0">
          {loading && !data ? (
            <TableSkeleton />
          ) : error && !data ? (
            <ErrorState error={error} onRetry={refetch} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={PhoneCall}
              title="No calls found"
              description="Place a call from the dashboard or adjust your filters."
              action={
                <Button size="sm" asChild>
                  <Link href="/make-call">Make Voice Call</Link>
                </Button>
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Call ID</TableHead>
                    <TableHead>Recipient</TableHead>
                    <TableHead>Message</TableHead>
                    <TableHead>Language</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Cost</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((call) => {
                    const log = call.call_logs?.[0];
                    return (
                      <TableRow key={call.id}>
                        <TableCell>
                          <button
                            onClick={() => void openDetails(call.id)}
                            className="font-mono text-xs font-medium text-indigo-600 hover:underline"
                          >
                            {call.id.slice(0, 8)}
                          </button>
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-medium">
                          {call.recipient_number}
                          <span className="ml-2 text-[10px] uppercase text-slate-400">
                            {call.requested_via}
                          </span>
                        </TableCell>
                        <TableCell className="max-w-[260px]">
                          <p className="truncate text-slate-700">{truncate(call.message, 64)}</p>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{call.language === "bn" ? "বাংলা" : "English"}</Badge>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={call.status} />
                          {call.error_message ? (
                            <p className="mt-1 max-w-[160px] truncate text-[10px] text-rose-600">
                              {call.error_message}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-slate-600">
                          {formatDuration(log?.duration_seconds ?? call.log?.duration_seconds)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-slate-600">
                          {formatCurrency(
                            log?.actual_cost ?? call.actual_cost ?? call.estimated_cost,
                            currency,
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                          {formatDate(call.created_at)}
                        </TableCell>
                        <TableCell>
                          <Button variant="ghost" size="icon" onClick={() => void openDetails(call.id)}>
                            <ChevronRight className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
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

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PhoneCall className="h-5 w-5 text-indigo-600" /> Call details
            </DialogTitle>
            <DialogDescription>
              {selected ? `Call ID ${selected.id}` : "Loading call record…"}
            </DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading timeline…
            </div>
          ) : selected ? (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-lg border bg-slate-50 p-4 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Recipient</p>
                  <p className="font-medium">{selected.recipient_number}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Status</p>
                  <StatusBadge status={selected.status} />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Language / Voice</p>
                  <p className="font-medium">
                    {selected.language === "bn" ? "Bangla" : "English"} · {selected.voice_id}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Provider call ID</p>
                  <p className="break-all font-mono text-xs">
                    {selected.log?.provider_call_id ?? "Not created yet"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Duration</p>
                  <p className="font-medium">
                    {formatDuration(selected.log?.duration_seconds)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Actual cost</p>
                  <p className="font-medium">
                    {formatCurrency(selected.log?.actual_cost ?? selected.actual_cost, currency)}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Message</p>
                <p className="mt-1 whitespace-pre-wrap rounded-lg border bg-white p-3 text-sm">
                  {selected.message}
                </p>
                {selected.error_message ? (
                  <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                    {selected.error_message}
                  </p>
                ) : null}
              </div>

              {selected.summary || selected.outcome || selected.interest ? (
                <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
                    AI call summary
                  </p>
                  {selected.summary ? (
                    <p className="mt-1 text-sm text-slate-700">{selected.summary}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {selected.outcome ? (
                      <Badge variant="outline">{titleCase(selected.outcome)}</Badge>
                    ) : null}
                    {selected.interest ? (
                      <Badge variant="outline">আগ্রহ: {selected.interest}</Badge>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {(selected.transcripts ?? []).length > 0 ? (
                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Transcript
                  </p>
                  <div className="max-h-72 space-y-2 overflow-y-auto rounded-lg border bg-white p-3">
                    {selected.transcripts!.map((turn: any) => (
                      <div
                        key={turn.id}
                        className={cn(
                          "rounded-lg px-3 py-2 text-sm",
                          turn.role === "agent"
                            ? "mr-8 bg-indigo-50 text-slate-800"
                            : "ml-8 bg-slate-100 text-slate-700",
                        )}
                      >
                        <p className="mb-0.5 text-[10px] font-semibold uppercase text-slate-500">
                          {turn.role === "agent" ? "AI" : "কাস্টমার"}
                        </p>
                        {turn.content}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {selected.recording ? (
                <div className="rounded-lg border p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                    <Headphones className="h-4 w-4 text-indigo-500" /> Call recording
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void loadRecording(selected.recording.id)}
                  >
                    <Headphones className="h-4 w-4" /> Load authorized playback
                  </Button>
                  {recordingUrl ? (
                    <audio controls src={recordingUrl} className="mt-2 w-full" />
                  ) : null}
                </div>
              ) : null}

              {selected.audio_url ? (
                <div className="rounded-lg border p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                    <Headphones className="h-4 w-4 text-indigo-500" /> Generated AI audio
                  </p>
                  <audio controls src={selected.audio_url} className="w-full" />
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Secure signed URL expires automatically.
                  </p>
                </div>
              ) : null}

              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                  Processing timeline
                </p>
                <div className="space-y-3">
                  {(selected.events ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">No timeline events yet.</p>
                  ) : (
                    selected.events!.map((event) => (
                      <div key={event.id} className="flex gap-3">
                        <div className="mt-1 flex flex-col items-center">
                          <span className="h-2 w-2 rounded-full bg-indigo-500" />
                          <span className="mt-1 h-full w-px bg-slate-200" />
                        </div>
                        <div className="pb-2">
                          <p className="text-sm font-medium text-slate-800">
                            {titleCase(event.status)}
                          </p>
                          <p className="text-xs text-muted-foreground">{event.detail}</p>
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            {formatDate(event.created_at)}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="flex flex-wrap justify-between gap-2 border-t pt-3">
                <div className="flex gap-2">
                  {selected.sms_command_id ? (
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/sms-commands?highlight=${selected.sms_command_id}`}>
                        View SMS command
                      </Link>
                    </Button>
                  ) : null}
                </div>
                {canCancel ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setCancelTarget(selected.id)}
                  >
                    <XCircle className="h-4 w-4" /> Cancel call
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => !open && setCancelTarget(null)}
        title="Cancel this call?"
        description="The call will be terminated if it is still in progress. The wallet reserve will be released. This action cannot be undone."
        confirmLabel="Cancel call"
        destructive
        loading={cancelling}
        onConfirm={() => void confirmCancel()}
      />
    </div>
  );
}
