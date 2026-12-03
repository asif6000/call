"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ChevronRight, Loader2, RefreshCw, PhoneCall } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StatusBadge } from "@/components/status-badge";
import { EmptyState, ErrorState } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { formatDate } from "@/lib/utils";

interface LiveCall {
  id: string;
  recipient_number: string;
  status: string;
  created_at: string;
  updated_at: string;
  campaign_id: string | null;
  agent_id: string | null;
  conversation_mode: string;
  call_logs?: Array<{ provider_call_id: string | null; status: string }>;
}

export default function LiveCallsPage() {
  const { data, loading, error, refetch } = useApi<{ items: LiveCall[] }>("/api/calls/live");
  const [tick, setTick] = useState(0);

  // Poll for live updates.
  useEffect(() => {
    const timer = setInterval(() => {
      void refetch();
      setTick((value) => value + 1);
    }, 10_000);
    return () => clearInterval(timer);
  }, [refetch]);

  const items = data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Calls"
        description="Calls currently queued, ringing or in conversation with the AI agent."
        actions={
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Refresh
          </Button>
        }
      />

      <Card>
        <CardHeader className="gap-2">
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-600" />
            In-flight calls
            <Badge variant="outline" className="ml-1">
              {items.length}
            </Badge>
            <span className="text-xs font-normal text-muted-foreground">
              auto-refreshes every 10s {tick > 0 ? `· ${tick} updates` : ""}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading && !data ? (
            <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading live calls…
            </div>
          ) : error && !data ? (
            <ErrorState error={error} onRetry={refetch} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={PhoneCall}
              title="No live calls right now"
              description="Start a campaign or make a one-off call to see live activity here."
              action={
                <Button size="sm" asChild>
                  <Link href="/make-call">Make Voice Call</Link>
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Call ID</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Voice mode</TableHead>
                  <TableHead>Provider call</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((call) => {
                  const log = call.call_logs?.[0];
                  return (
                    <TableRow key={call.id}>
                      <TableCell>
                        <Link
                          href={`/calls?highlight=${call.id}`}
                          className="font-mono text-xs font-medium text-indigo-600 hover:underline"
                        >
                          {call.id.slice(0, 8)}
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium">
                        {call.recipient_number}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={call.status} />
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {call.conversation_mode === "realtime" ? "Realtime AI" : "Scripted audio"}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-500">
                        {log?.provider_call_id ? log.provider_call_id.slice(0, 18) : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(call.created_at)}
                      </TableCell>
                      <TableCell>
                        <Button variant="ghost" size="icon" asChild>
                          <Link href={`/calls?highlight=${call.id}`}>
                            <ChevronRight className="h-4 w-4" />
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
