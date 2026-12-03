"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  FlaskConical,
  Loader2,
  PhoneOutgoing,
  Radio,
  Send,
  Server,
  ShieldAlert,
  Webhook,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/copy-button";
import { ErrorState, TableSkeleton } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import type { MeResponse, SettingsResponse } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";

const SIMULATOR_STATUSES = ["ringing", "answered", "completed", "busy", "no_answer", "failed"];

const TELEPHONY_CONTRACT = `POST /api/webhooks/telephony/<provider>
x-telephony-signature: <provider signature>

{
  "event_id": "evt_123",
  "event_type": "call.completed",
  "provider_call_id": "CA123",
  "call_request_id": "<uuid>",
  "status": "completed",
  "duration_seconds": 42,
  "cost": 0.35,
  "currency": "USD",
  "occurred_at": "2026-01-01T10:05:00Z"
}`;

export default function TelephonySettingsPage() {
  const me = useApi<MeResponse>("/api/me");
  const settingsApi = useApi<SettingsResponse>("/api/settings");
  const isAdmin = me.data?.role === "admin";

  const telephony = settingsApi.data?.providers.telephony;
  const environment = settingsApi.data?.environment;

  const [callId, setCallId] = useState("");
  const [simStatus, setSimStatus] = useState("answered");
  const [duration, setDuration] = useState("15");
  const [simulating, setSimulating] = useState(false);

  const simulatorAvailable =
    isAdmin && telephony?.provider === "mock" && environment?.node_env !== "production";

  async function simulate() {
    if (!callId.trim()) {
      toast.error("Enter a call request ID");
      return;
    }
    setSimulating(true);
    try {
      const result = await apiFetch<any>("/api/dev/telephony/simulate", {
        method: "POST",
        body: JSON.stringify({
          call_request_id: callId.trim(),
          status: simStatus,
          duration_seconds: simStatus === "completed" ? Number(duration) || 15 : undefined,
        }),
      });
      toast.success(`Simulated ${simStatus} event for call`);
      void result;
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Telephony Settings"
        description="Outbound call provider, webhook delivery, caller ID and per-minute rate configuration."
      />

      {settingsApi.loading && !settingsApi.data ? (
        <TableSkeleton rows={4} />
      ) : settingsApi.error && !settingsApi.data ? (
        <ErrorState error={settingsApi.error} onRetry={settingsApi.refetch} />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <PhoneOutgoing className="h-4 w-4 text-indigo-500" /> Telephony provider
                </CardTitle>
                <CardDescription>
                  Calls are only placed after consent and wallet checks pass.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Provider</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-medium">
                      <Radio className="h-3.5 w-3.5 text-indigo-500" />
                      {telephony?.provider ?? "—"}
                      <Badge variant={telephony?.configured ? "success" : "warning"}>
                        {telephony?.configured ? "Configured" : "Missing env"}
                      </Badge>
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Caller ID</p>
                    <p className="mt-1 font-mono text-sm font-medium">
                      {telephony?.from_number ?? "Not configured"}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Rate</p>
                    <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
                      <Coins className="h-3.5 w-3.5 text-indigo-500" />
                      {telephony?.rate_configured
                        ? `${formatCurrency(telephony.rate_per_minute, telephony.currency)} / min`
                        : "Rate not configured"}
                    </p>
                  </div>
                </div>

                {telephony?.missing?.length ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5" /> Missing environment variables
                    </p>
                    <p className="mt-1 font-mono">{telephony.missing.join(", ")}</p>
                  </div>
                ) : null}

                <div>
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Status webhook URL
                  </p>
                  <div className="rounded-lg border bg-slate-900 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <code className="break-all font-mono text-xs text-emerald-300">
                        {telephony?.status_webhook ?? "—"}
                      </code>
                      <CopyButton value={telephony?.status_webhook ?? ""} />
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Configure this URL with your provider for call status callbacks. Signature
                    verification is enforced by the adapter.
                  </p>
                </div>

                <p className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Caller ID is fixed to the configured provider number. Caller-ID spoofing is not
                  supported and outbound calls are only made to consented recipients.
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Server className="h-4 w-4 text-indigo-500" /> Runtime
                </CardTitle>
                <CardDescription>Queue, database and environment health.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <span className="text-muted-foreground">Environment</span>
                  <Badge variant={environment?.node_env === "production" ? "danger" : "primary"}>
                    {environment?.node_env ?? "—"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <span className="text-muted-foreground">Queue driver</span>
                  <span className="font-medium">{environment?.queue_driver ?? "—"}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <span className="text-muted-foreground">Redis</span>
                  <Badge variant={environment?.redis_configured ? "success" : "warning"}>
                    {environment?.redis_configured ? "Connected config" : "Not configured"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <span className="text-muted-foreground">Supabase</span>
                  <Badge variant={environment?.supabase_configured ? "success" : "danger"}>
                    {environment?.supabase_configured ? "Configured" : "Missing"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <span className="text-muted-foreground">Rate per minute</span>
                  <span className="font-medium">
                    {telephony?.rate_configured
                      ? formatCurrency(telephony.rate_per_minute, telephony.currency)
                      : "Not configured"}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {!telephony?.rate_configured ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              TELEPHONY_RATE_PER_MINUTE is 0 or unset. Calls remain affordable only when a real rate
              is configured; the dashboard will show “Rate not configured” until then.
            </p>
          ) : null}

          {simulatorAvailable ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 text-amber-500" /> Development call simulator
                </CardTitle>
                <CardDescription>
                  The mock telephony provider is active. Send a synthetic status event to move a
                  queued call through ringing, answered and completed without dialing a real phone.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="sim-call">Call request ID</Label>
                    <Input
                      id="sim-call"
                      placeholder="00000000-0000-0000-0000-000000000000"
                      value={callId}
                      onChange={(event) => setCallId(event.target.value)}
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sim-status">Status</Label>
                    <Select
                      id="sim-status"
                      value={simStatus}
                      onChange={(event) => setSimStatus(event.target.value)}
                    >
                      {SIMULATOR_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="sim-duration">Duration (seconds)</Label>
                    <Input
                      id="sim-duration"
                      type="number"
                      min={0}
                      value={duration}
                      onChange={(event) => setDuration(event.target.value)}
                      disabled={simStatus !== "completed"}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => void simulate()} disabled={simulating}>
                    {simulating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Send simulator event
                  </Button>
                  <Button variant="outline" asChild>
                    <Link href="/calls">Find call ID in Call Logs</Link>
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Requires the call to already have a provider call log (worker processed). Events
                  are idempotent, so sending the same status twice will not duplicate charges.
                </p>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Webhook className="h-4 w-4 text-indigo-500" /> Status webhook contract
              </CardTitle>
              <CardDescription>
                Normalized events from the telephony adapter. Duration and cost settle the wallet
                hold.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 lg:grid-cols-2">
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 text-[11px] leading-relaxed text-slate-100">
                {TELEPHONY_CONTRACT}
              </pre>
              <div className="space-y-3 text-sm text-slate-700">
                <p className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  Events are deduplicated by provider event ID.
                </p>
                <p className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  On completion, the reserved hold is settled against the actual cost; failures and
                  cancellations are refunded.
                </p>
                <p className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  Twilio uses a signed TwiML audio route so recordings and audio files are never
                  public.
                </p>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
