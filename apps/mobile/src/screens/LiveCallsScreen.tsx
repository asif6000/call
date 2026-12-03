import React, { useCallback, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { apiFetch } from "../lib/api";
import type { LiveCall } from "../lib/types";
import {
  Card,
  Empty,
  ErrorBox,
  Loading,
  StatusBadge,
  formatDate,
} from "../components/ui";

export function LiveCallsScreen() {
  const [items, setItems] = useState<LiveCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await apiFetch<{ items: LiveCall[] }>("/api/calls/live");
      setItems(result.items);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(), 10_000);
      return () => clearInterval(timer);
    }, [load]),
  );

  if (loading && items.length === 0) return <Loading label="Loading live calls…" />;
  if (error && items.length === 0) return <ErrorBox message={error} onRetry={() => void load()} />;

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(item) => item.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
      ListEmptyComponent={
        <Empty
          title="No live calls right now"
          description="Start a campaign to see live activity here."
        />
      }
      renderItem={({ item }) => (
        <Card>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.number}>{item.recipient_number}</Text>
              <Text style={styles.meta}>
                {formatDate(item.created_at)} ·{" "}
                {item.conversation_mode === "realtime" ? "Realtime AI" : "Scripted audio"}
              </Text>
              <Text style={styles.metaMono}>{item.id.slice(0, 8)}</Text>
            </View>
            <StatusBadge status={item.status} />
          </View>
        </Card>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  content: { padding: 16, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  number: { fontSize: 15, fontWeight: "700", color: "#0f172a" },
  meta: { fontSize: 11, color: "#64748b", marginTop: 2 },
  metaMono: { fontSize: 10, color: "#94a3b8", fontFamily: "monospace", marginTop: 2 },
});
