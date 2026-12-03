"use client";

import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  MessageSquare,
  Phone,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Wallet as WalletIcon,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/status-badge";
import { ErrorState, LoadingState, EmptyState } from "@/components/states";
import {
  DailyCallsChart,
  MonthlyCallsChart,
  SmsActivityChart,
  SpendingChart,
  SuccessRateChart,
} from "@/components/dashboard-charts";
import { useApi } from "@/lib/hooks";
import type { DashboardResponse } from "@/lib/types";
import {
  formatCurrency,
  formatDuration,
  formatNumber,
  formatDate,
  truncate,
} from "@/lib/utils";

export default function DashboardPage() {
  const { data, loading, error, refetch } = useApi<DashboardResponse>("/api/dashboard");

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" description="Loading platform overview…" />
        <LoadingState />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard" />
        <Card>
          <ErrorState error={error} onRetry={refetch} />
        </Card>
      </div>
    );
  }

  if (!data) return null;

  const totals = data.stats.totals;
  const otherCalls = Math.max(
    Number(totals.total_calls) -
      Number(totals.answered_calls) -
      Number(totals.failed_calls),
    0,
  );
  const mockMode =
    data.providers.sms.provider === "mock" ||
    data.providers.tts.provider === "mock" ||
    data.providers.telephony.provider === "mock";
  const unconfigured = [
    !data.providers.tts.configured ? "TTS" : null,
    !data.providers.telephony.configured ? "Telephony" : null,
    !data.providers.sms.configured ? "SMS" : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Operational overview of SMS commands, AI voice calls, spending and call outcomes."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={refetch} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button size="sm" asChild>
              <Link href="/make-call">
                <PhoneCall className="h-4 w-4" />
                Make Voice Call
              </Link>
            </Button>
          </>
        }
      />

      {mockMode ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-medium">Development provider mode is active</p>
            <p className="text-amber-800">
              Mock SMS, TTS, or telephony adapters do not place real calls or send real SMS. Configure
              authorized providers before production use. See{" "}
              <Link className="underline" href="/telephony-settings">
                Telephony
              </Link>{" "}
              and{" "}
              <Link className="underline" href="/voice-settings">
                AI Voice
              </Link>{" "}
              settings.
            </p>
          </div>
        </div>
      ) : null}

      {unconfigured.length > 0 ? (
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <p className="font-medium">Provider configuration incomplete</p>
            <p>Missing configuration: {unconfigured.join(", ")}. Calls will be rejected until fixed.</p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total SMS Commands"
          value={formatNumber(totals.total_sms)}
          hint={`${formatNumber(totals.processed_sms)} processed`}
          icon={MessageSquare}
          tone="indigo"
        />
        <StatCard
          label="Total Calls"
          value={formatNumber(totals.total_calls)}
          hint={`${formatNumber(totals.queued_calls)} queued`}
          icon={Phone}
          tone="sky"
        />
        <StatCard
          label="Answered Calls"
          value={formatNumber(totals.answered_calls)}
          hint={`${formatNumber(totals.completed_calls)} completed`}
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatCard
          label="Failed Calls"
          value={formatNumber(totals.failed_calls)}
          hint="Failed, busy or no answer"
          icon={PhoneOff}
          tone="rose"
        />
        <StatCard
          label="Call Duration"
          value={formatDuration(totals.total_duration)}
          hint="Total connected time"
          icon={Clock3}
          tone="violet"
        />
        <StatCard
          label="Total Spending"
          value={formatCurrency(totals.total_spending, data.wallet.currency)}
          hint="Actual provider charges"
          icon={WalletIcon}
          tone="amber"
        />
        <StatCard
          label="Wallet Balance"
          value={formatCurrency(
            data.scope === "all" ? totals.wallet_balance : data.wallet.balance,
            data.wallet.currency,
          )}
          hint={data.scope === "all" ? "Platform wallet balance" : "Prepaid available balance"}
          icon={ShieldCheck}
          tone="emerald"
        />
        <StatCard
          label="SMS Rejected"
          value={formatNumber(totals.rejected_sms)}
          hint="Policy or validation failures"
          icon={AlertTriangle}
          tone="slate"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Daily Calls</CardTitle>
              <CardDescription>Outbound calls and answered calls, last 14 days</CardDescription>
            </div>
            <Badge variant="primary" className="gap-1">
              <Activity className="h-3 w-3" /> Live data
            </Badge>
          </CardHeader>
          <CardContent>
            <DailyCallsChart data={data.stats.daily_calls} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Call Success Rate</CardTitle>
            <CardDescription>Answered vs failed and in-progress</CardDescription>
          </CardHeader>
          <CardContent>
            <SuccessRateChart
              answered={Number(totals.answered_calls)}
              failed={Number(totals.failed_calls)}
              other={otherCalls}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Monthly Calls</CardTitle>
            <CardDescription>Last 6 months</CardDescription>
          </CardHeader>
          <CardContent>
            <MonthlyCallsChart data={data.stats.monthly_calls} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>SMS Command Activity</CardTitle>
            <CardDescription>Inbound commands, last 14 days</CardDescription>
          </CardHeader>
          <CardContent>
            <SmsActivityChart data={data.stats.sms_activity} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Monthly Spending</CardTitle>
            <CardDescription>Actual call charges, last 6 months</CardDescription>
          </CardHeader>
          <CardContent>
            <SpendingChart data={data.stats.monthly_spending} currency={data.wallet.currency} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Recent Calls</CardTitle>
              <CardDescription>Latest outbound call attempts</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/calls">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {data.recent_calls.length === 0 ? (
              <EmptyState
                icon={PhoneCall}
                title="No calls yet"
                description="Start with a voice call or send an authorized CALL SMS."
                action={
                  <Button size="sm" asChild>
                    <Link href="/make-call">Make Voice Call</Link>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y">
                {data.recent_calls.map((call) => (
                  <Link
                    key={call.id}
                    href={`/calls?highlight=${call.id}`}
                    className="flex items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">{call.recipient_number}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {truncate(call.message, 56)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <StatusBadge status={call.status} />
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {formatDate(call.created_at)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Recent SMS Commands</CardTitle>
              <CardDescription>Allowlisted sender activity</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/sms-commands">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {data.recent_sms.length === 0 ? (
              <EmptyState
                icon={MessageSquare}
                title="No SMS commands yet"
                description="Send CALL 01XXXXXXXXX message from an authorized number."
              />
            ) : (
              <div className="divide-y">
                {data.recent_sms.map((sms) => (
                  <div
                    key={sms.id}
                    className="flex items-center justify-between gap-3 px-5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        {sms.command_type} · {sms.recipient_number ?? sms.sender_number}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {truncate(sms.message, 60)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <StatusBadge status={sms.processing_status} />
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {formatDate(sms.received_at)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
