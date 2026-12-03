"use client";

import { useMemo, useState } from "react";
import {
  Loader2,
  BarChart3,
  RefreshCw,
  Info,
  PhoneCall,
  PhoneIncoming,
  CheckCircle2,
  Timer,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/stat-card";
import { EmptyState, ErrorState } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { formatCurrency, formatDuration } from "@/lib/utils";

interface OverviewResponse {
  period: { days: number };
  totals: {
    calls: number;
    answered: number;
    successful: number;
    failed: number;
    by_status: Record<string, number>;
    total_minutes: number;
    total_seconds: number;
    average_duration_seconds: number;
    answer_rate: number;
    success_rate: number;
  };
  costs: {
    by_type: Record<string, number>;
    total: number;
    currencies: string[];
    unpriced_records: number;
    note: string | null;
  };
  daily: Array<{ date: string; total: number; answered: number; failed: number; seconds: number }>;
}

interface CampaignAnalytics {
  items: Array<{
    id: string;
    name: string;
    status: string;
    contacts: number;
    contact_status: Record<string, number>;
    cost: { total: number; fully_priced: boolean } | null;
  }>;
}

const RANGES = [
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
];

const COST_LABELS: Record<string, string> = {
  telephony: "Telephony",
  ai_voice: "AI voice",
  transcription: "Transcription",
  recording_storage: "Recording storage",
  llm: "LLM",
};

export default function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const overview = useApi<OverviewResponse>(`/api/analytics/overview?days=${days}`);
  const campaigns = useApi<CampaignAnalytics>("/api/analytics/campaigns");

  const data = overview.data;
  const currency = data?.costs.currencies[0] ?? "USD";

  const dailyChart = useMemo(() => {
    return (data?.daily ?? []).map((entry) => ({
      date: entry.date.slice(5),
      Answered: entry.answered,
      Failed: entry.failed,
      Unanswered: Math.max(0, entry.total - entry.answered - entry.failed),
    }));
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Call outcomes, duration and cost across your whole calling operation. Costs come from recorded usage and configured rates only."
        actions={
          <div className="flex gap-2">
            {RANGES.map((range) => (
              <Button
                key={range.days}
                size="sm"
                variant={days === range.days ? "default" : "outline"}
                onClick={() => setDays(range.days)}
              >
                {range.label}
              </Button>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void overview.refetch();
                void campaigns.refetch();
              }}
            >
              {overview.loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
            </Button>
          </div>
        }
      />

      {overview.loading && !data ? (
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Computing analytics…
        </div>
      ) : overview.error && !data ? (
        <ErrorState error={overview.error} onRetry={overview.refetch} />
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={PhoneCall}
              label="Total calls"
              value={String(data.totals.calls)}
              hint={`${data.totals.answered} answered`}
            />
            <StatCard
              icon={PhoneIncoming}
              label="Answer rate"
              value={`${data.totals.answer_rate}%`}
              hint={`${data.totals.failed} failed / busy / no answer`}
            />
            <StatCard
              icon={CheckCircle2}
              label="Conversation success"
              value={`${data.totals.success_rate}%`}
              hint={`${data.totals.successful} completed conversations`}
            />
            <StatCard
              icon={Timer}
              label="Avg. call duration"
              value={formatDuration(data.totals.average_duration_seconds)}
              hint={`${data.totals.total_minutes} total minutes`}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <BarChart3 className="h-4 w-4 text-indigo-600" /> Daily calls
                </CardTitle>
              </CardHeader>
              <CardContent className="h-72">
                {dailyChart.length === 0 ? (
                  <EmptyState title="No calls in this period" description="Call activity will appear here." />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailyChart}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="date" fontSize={11} tickLine={false} axisLine={false} />
                      <YAxis fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="Answered" stackId="calls" fill="#4f46e5" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Unanswered" stackId="calls" fill="#c7d2fe" />
                      <Bar dataKey="Failed" stackId="calls" fill="#fda4af" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <BarChart3 className="h-4 w-4 text-violet-600" /> Cost by category
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {Object.entries(data.costs.by_type).length === 0 ? (
                  <EmptyState
                    title="No usage recorded yet"
                    description="Usage rows appear as calls are made."
                  />
                ) : (
                  Object.entries(data.costs.by_type).map(([type, amount]) => (
                    <div key={type} className="flex items-center justify-between text-sm">
                      <span className="text-slate-600">{COST_LABELS[type] ?? type}</span>
                      <span className="font-medium">
                        {formatCurrency(amount, currency)}
                      </span>
                    </div>
                  ))
                )}
                <div className="flex items-center justify-between border-t pt-3 text-sm font-semibold">
                  <span>Total ({days} days)</span>
                  <span>{formatCurrency(data.costs.total, currency)}</span>
                </div>
                {data.costs.note ? (
                  <p className="flex gap-1.5 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {data.costs.note}
                  </p>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Campaign performance</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(campaigns.data?.items ?? []).length === 0 ? (
                <EmptyState title="No campaigns yet" description="Campaign analytics appear here." />
              ) : (
                <div className="divide-y">
                  {campaigns.data!.items.map((campaign) => {
                    const completed = campaign.contact_status.completed ?? 0;
                    const progress =
                      campaign.contacts > 0
                        ? Math.round((completed / campaign.contacts) * 100)
                        : 0;
                    return (
                      <div
                        key={campaign.id}
                        className="flex flex-col gap-2 px-6 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <p className="text-sm font-medium text-slate-800">{campaign.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {campaign.contacts} contacts · {completed} completed ·{" "}
                            {campaign.contact_status.failed ?? 0} failed
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-indigo-500"
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                          <Badge variant="outline">{campaign.status}</Badge>
                          <span className="w-24 text-right text-sm font-medium">
                            {campaign.cost
                              ? formatCurrency(campaign.cost.total, currency)
                              : "—"}
                            {campaign.cost && !campaign.cost.fully_priced ? (
                              <span className="ml-1 text-[10px] text-amber-600">partly unpriced</span>
                            ) : null}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
