import React, { useCallback, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { apiFetch } from "../lib/api";
import type { CallRow, Paginated } from "../lib/types";
import {
  Card,
  Empty,
  ErrorBox,
  Loading,
  StatusBadge,
  formatCurrency,
  formatDate,
  formatDuration,
} from "../components/ui";

const PAGE_SIZE = 20;

export function CallsScreen() {
  const [items, setItems] = useState<CallRow[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (targetPage: number, replace: boolean) => {
    setError(null);
    try {
      const result = await apiFetch<Paginated<CallRow>>(
        `/api/calls?page=${targetPage}&page_size=${PAGE_SIZE}`,
      );
      setTotal(result.total);
      setPage(result.page);
      setItems((prev) => (replace ? result.items : [...prev, ...result.items]));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      setItems([]);
      void load(1, true);
    }, [load]),
  );

  if (loading && items.length === 0) return <Loading label="Loading call history…" />;
  if (error && items.length === 0) return <ErrorBox message={error} onRetry={() => void load(1, true)} />;

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(item) => item.id}
      onEndReachedThreshold={0.3}
      onEndReached={() => {
        if (items.length < total) void load(page + 1, false);
      }}
      refreshControl={
        <RefreshControl
          refreshing={loading}
          onRefresh={() => {
            setLoading(true);
            void load(1, true);
          }}
        />
      }
      ListEmptyComponent={
        <Empty title="No calls found" description="Place a call from the web dashboard." />
      }
      ListFooterComponent={
        items.length < total ? (
          <Text style={styles.footer}>Loading more… ({items.length}/{total})</Text>
        ) : (
          <Text style={styles.footer}>All {total} calls loaded</Text>
        )
      }
      renderItem={({ item }) => {
        const log = item.call_logs?.[0];
        return (
          <Card>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.number}>{item.recipient_number}</Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {formatDate(item.created_at)} · {formatDuration(log?.duration_seconds)} ·{" "}
                  {formatCurrency(log?.actual_cost ?? item.estimated_cost)}
                </Text>
              </View>
              <StatusBadge status={item.status} />
            </View>
            <Text style={styles.message} numberOfLines={2}>
              {item.message}
            </Text>
          </Card>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  content: { padding: 16, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  number: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  meta: { fontSize: 11, color: "#64748b", marginTop: 2 },
  message: { fontSize: 12, color: "#475569", marginTop: 6 },
  footer: { fontSize: 11, color: "#94a3b8", textAlign: "center", paddingVertical: 12 },
});
