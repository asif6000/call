"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronRight,
  Filter,
  Headphones,
  Loader2,
  MessageSquare,
  PhoneCall,
  RotateCcw,
  Search,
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
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import type { Paginated, SmsRow } from "@/lib/types";
import { formatDate, formatDuration, titleCase, truncate } from "@/lib/utils";

interface SmsDetail extends SmsRow {
  call: any;
  call_events: any[];
  audit_events: any[];
  audio_url?: string | null;
}

const STATUS_OPTIONS = ["", "received", "queued", "processing", "completed", "rejected", "failed"];
const COMMAND_OPTIONS = ["", "CALL", "STOP", "UNKNOWN"];

export default function SmsCommandsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [commandType, setCommandType] = useState("");
  const [sender, setSender] = useState("");
  const [recipient, setRecipient] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const path = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), page_size: "20" });
    if (status) params.set("status", status);
    if (commandType) params.set("command_type", commandType);
    if (sender.trim()) params.set("sender", sender.trim());
    if (recipient.trim()) params.set("recipient", recipient.trim());
    if (search.trim()) params.set("search", search.trim());
    if (from) params.set("from", `${from}T00:00:00.000Z`);
    if (to) params.set("to", `${to}T23:59:59.999Z`);
    return `/api/sms-commands?${params.toString()}`;
  }, [page, status, commandType, sender, recipient, search, from, to]);

  const { data, loading, error, refetch } = useApi<Paginated<SmsRow>>(path);

  const [selected, setSelected] = useState<SmsDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const openedHighlight = useRef(false);

  async function openDetails(id: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setSelected(null);
    try {
      const detail = await apiFetch<SmsDetail>(`/api/sms-commands/${id}`);
      if (detail.call?.id) {
        try {
          const callDetail = await apiFetch<any>(`/api/calls/${detail.call.id}`);
          detail.audio_url = callDetail.audio_url;
          detail.call = { ...detail.call, ...callDetail };
          detail.call_events = callDetail.events ?? detail.call_events;
        } catch {
          // Call detail may be unavailable; SMS detail is still usable.
        }
      }
      setSelected(detail);
    } catch (err) {
      toast.error((err as Error).message);
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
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

  function resetFilters() {
    setStatus("");
    setCommandType("");
    setSender("");
    setRecipient("");
    setSearch("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="SMS Commands"
        description="Inbound gateway messages, parsed CALL/STOP commands, audio generation and resulting calls."
        actions={
          <Button variant="outline" size="sm" onClick={() => setShowFilters((value) => !value)}>
            <Filter className="h-4 w-4" /> Advanced filters
          </Button>
        }
      />

      <Card>
        <CardHeader className="gap-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <CardTitle className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-indigo-500" /> Command records
            </CardTitle>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Search SMS content"
                  className="pl-9 sm:w-64"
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
            <div className="grid gap-3 rounded-lg border bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">Sender number</label>
                <Input
                  placeholder="+8801…"
                  value={sender}
                  onChange={(event) => {
                    setSender(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">Recipient number</label>
                <Input
                  placeholder="+8801…"
                  value={recipient}
                  onChange={(event) => {
                    setRecipient(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600">Command</label>
                <Select
                  value={commandType}
                  onChange={(event) => {
                    setCommandType(event.target.value);
                    setPage(1);
                  }}
                >
                  {COMMAND_OPTIONS.map((item) => (
                    <option key={item || "all"} value={item}>
                      {item || "All commands"}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
                    <CalendarDays className="h-3 w-3" /> From
                  </label>
                  <Input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
                </div>
                <div className="space-y-1">
                  <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
                    <CalendarDays className="h-3 w-3" /> To
                  </label>
                  <Input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
                </div>
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <Button variant="ghost" size="sm" onClick={resetFilters}>
                  <RotateCcw className="h-4 w-4" /> Reset all filters
                </Button>
              </div>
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
              icon={MessageSquare}
              title="No SMS commands"
              description="Inbound messages from allowlisted senders will appear here. Configure the SMS gateway webhook first."
              action={
                <Button size="sm" variant="outline" asChild>
                  <Link href="/sms-settings">SMS Gateway Settings</Link>
                </Button>
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>SMS ID</TableHead>
                    <TableHead>Sender</TableHead>
                    <TableHead>Recipient</TableHead>
                    <TableHead>Message</TableHead>
                    <TableHead>Command</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Audio</TableHead>
                    <TableHead>Call</TableHead>
                    <TableHead>Received</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((sms) => (
                    <TableRow key={sms.id}>
                      <TableCell>
                        <button
                          onClick={() => void openDetails(sms.id)}
                          className="font-mono text-xs font-medium text-indigo-600 hover:underline"
                        >
                          {sms.id.slice(0, 8)}
                        </button>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{sms.sender_number}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">
                        {sms.recipient_number ?? "—"}
                      </TableCell>
                      <TableCell className="max-w-[240px]">
                        <p className="truncate text-slate-700">{truncate(sms.message, 56)}</p>
                        {sms.error_message ? (
                          <p className="truncate text-[10px] text-rose-600">{sms.error_message}</p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            sms.command_type === "CALL"
                              ? "primary"
                              : sms.command_type === "STOP"
                                ? "warning"
                                : "default"
                          }
                        >
                          {sms.command_type}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={sms.processing_status} />
                      </TableCell>
                      <TableCell>
                        {sms.audio ? (
                          <Badge variant="success">Ready</Badge>
                        ) : sms.call ? (
                          <Badge variant="warning">Pending</Badge>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {sms.call ? <StatusBadge status={sms.call.status} /> : <span className="text-xs text-slate-400">—</span>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(sms.received_at)}
                      </TableCell>
                      <TableCell>
                        <Button variant="ghost" size="icon" onClick={() => void openDetails(sms.id)}>
                          <ChevronRight className="h-4 w-4" />
                        </Button>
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

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-indigo-600" /> SMS command details
            </DialogTitle>
            <DialogDescription>
              {selected ? `SMS ID ${selected.id} · ${selected.provider}` : "Loading command…"}
            </DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : selected ? (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-lg border bg-slate-50 p-4 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-xs text-muted-foreground">Sender</p>
                  <p className="font-medium">{selected.sender_number}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Command</p>
                  <Badge variant={selected.command_type === "CALL" ? "primary" : "warning"}>
                    {selected.command_type}
                  </Badge>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Recipient</p>
                  <p className="font-medium">{selected.recipient_number ?? "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Processing status</p>
                  <StatusBadge status={selected.processing_status} />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Provider message ID</p>
                  <p className="break-all font-mono text-xs">{selected.provider_message_id}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Received</p>
                  <p className="text-xs">{formatDate(selected.received_at)}</p>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Raw SMS</p>
                <p className="mt-1 whitespace-pre-wrap rounded-lg border bg-white p-3 text-sm">
                  {selected.message}
                </p>
              </div>

              {selected.error_message ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  {selected.error_message}
                </p>
              ) : null}

              {selected.call ? (
                <div className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        <PhoneCall className="h-4 w-4 text-indigo-500" /> Related call
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {selected.call.recipient_number} ·{" "}
                        {formatDuration(selected.call.log?.duration_seconds)} ·{" "}
                        {selected.call.provider ?? "provider pending"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={selected.call.status} />
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/calls?highlight=${selected.call.id}`}>Open call</Link>
                      </Button>
                    </div>
                  </div>
                  {selected.audio_url ? (
                    <div className="mt-3">
                      <p className="mb-1 flex items-center gap-1 text-xs font-medium text-slate-600">
                        <Headphones className="h-3.5 w-3.5" /> Generated AI audio
                      </p>
                      <audio controls src={selected.audio_url} className="w-full" />
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                  Processing timeline
                </p>
                <div className="space-y-3">
                  <div className="flex gap-3">
                    <span className="mt-1.5 h-2 w-2 rounded-full bg-indigo-500" />
                    <div>
                      <p className="text-sm font-medium">SMS received</p>
                      <p className="text-xs text-muted-foreground">{formatDate(selected.received_at)}</p>
                    </div>
                  </div>
                  {selected.processed_at ? (
                    <div className="flex gap-3">
                      <span
                        className={`mt-1.5 h-2 w-2 rounded-full ${
                          selected.processing_status === "rejected" || selected.processing_status === "failed"
                            ? "bg-rose-500"
                            : "bg-emerald-500"
                        }`}
                      />
                      <div>
                        <p className="text-sm font-medium">
                          Command {titleCase(selected.processing_status)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(selected.processed_at)}
                        </p>
                      </div>
                    </div>
                  ) : null}
                  {(selected.call_events ?? []).map((event) => (
                    <div key={event.id} className="flex gap-3">
                      <span className="mt-1.5 h-2 w-2 rounded-full bg-sky-500" />
                      <div>
                        <p className="text-sm font-medium">{titleCase(event.status)}</p>
                        <p className="text-xs text-muted-foreground">{event.detail}</p>
                        <p className="text-[10px] text-slate-400">{formatDate(event.created_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
