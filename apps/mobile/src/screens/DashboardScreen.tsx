import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { RefreshControl } from "react-native";
import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { apiFetch } from "../lib/api";
import type { DashboardResponse } from "../lib/types";
import {
  Card,
  Empty,
  ErrorBox,
  Loading,
  SectionTitle,
  StatCard,
  StatusBadge,
  formatCurrency,
  formatDate,
  formatDuration,
  styles as ui,
} from "../components/ui";

export function DashboardScreen() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await apiFetch<DashboardResponse>("/api/dashboard"));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (loading && !data) return <Loading label="Loading dashboard…" />;
  if (error && !data) return <ErrorBox message={error} onRetry={() => void load()} />;
  if (!data) return <Empty title="No data" />;

  const t = data.stats.totals;
  const currency = data.wallet.currency ?? "USD";

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={styles.walletText}>
        Wallet balance: {formatCurrency(data.wallet.balance, currency)}
      </Text>

      <View style={styles.grid}>
        <StatCard label="Total calls" value={String(t.total_calls)} />
        <StatCard label="Answered" value={String(t.answered_calls)} />
        <StatCard label="Completed" value={String(t.completed_calls)} />
        <StatCard label="Failed" value={String(t.failed_calls)} />
        <StatCard label="Total minutes" value={formatDuration(t.total_duration)} />
        <StatCard label="Total spending" value={formatCurrency(t.total_spending, currency)} />
      </View>

      <SectionTitle>Recent calls</SectionTitle>
      {data.recent_calls.length === 0 ? (
        <Card>
          <Empty title="No calls yet" description="Start a campaign or make a one-off call." />
        </Card>
      ) : (
        <View style={{ gap: 8 }}>
          {data.recent_calls.map((call) => {
            const log = call.call_logs?.[0];
            return (
              <Card key={call.id}>
                <View style={styles.callRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.callNumber}>{call.recipient_number}</Text>
                    <Text style={styles.callMeta} numberOfLines={1}>
                      {formatDate(call.created_at)} · {formatDuration(log?.duration_seconds)} ·{" "}
                      {formatCurrency(log?.actual_cost ?? call.estimated_cost, currency)}
                    </Text>
                  </View>
                  <StatusBadge status={call.status} />
                </View>
                <Text style={ui.muted} numberOfLines={2}>
                  {call.message}
                </Text>
              </Card>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  content: { padding: 16, gap: 12 },
  walletText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#4f46e5",
    backgroundColor: "#eef2ff",
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: "hidden",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  callRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  callNumber: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  callMeta: { fontSize: 11, color: "#64748b", marginTop: 2 },
});
