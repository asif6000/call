import React from "react";
import { ActivityIndicator, StyleSheet, Text, View, ViewStyle } from "react-native";

const THEME = {
  indigo: "#4f46e5",
  indigoLight: "#eef2ff",
  bg: "#f8fafc",
  card: "#ffffff",
  border: "#e2e8f0",
  text: "#0f172a",
  muted: "#64748b",
  emerald: "#059669",
  rose: "#e11d48",
  amber: "#d97706",
  slate: "#475569",
};

export function Card({ style, children }: { style?: ViewStyle; children: React.ReactNode }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card style={styles.statCard}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
      {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
    </Card>
  );
}

const STATUS_COLORS: Record<string, string> = {
  completed: THEME.emerald,
  answered: THEME.indigo,
  ringing: THEME.amber,
  queued: THEME.slate,
  processing: THEME.slate,
  busy: THEME.amber,
  no_answer: THEME.amber,
  failed: THEME.rose,
  cancelled: THEME.rose,
};

export function StatusBadge({ status }: { status: string }) {
  const color = STATUS_COLORS[status] ?? THEME.slate;
  return (
    <View style={[styles.badge, { backgroundColor: `${color}1a` }]}>
      <Text style={[styles.badgeText, { color }]}>{status.replace(/_/g, " ")}</Text>
    </View>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <View style={styles.centered}>
      <ActivityIndicator color={THEME.indigo} />
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card style={styles.errorCard}>
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? (
        <Text onPress={onRetry} style={styles.retryText}>
          Tap to retry
        </Text>
      ) : null}
    </Card>
  );
}

export function Empty({ title, description }: { title: string; description?: string }) {
  return (
    <View style={styles.centered}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {description ? <Text style={styles.muted}>{description}</Text> : null}
    </View>
  );
}

export function formatCurrency(value: number | string | null | undefined, currency = "USD") {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return "—";
  return `${n.toFixed(2)} ${currency}`;
}

export function formatDuration(seconds: number | null | undefined) {
  const s = Number(seconds ?? 0);
  if (!Number.isFinite(s) || s <= 0) return "—";
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return m > 0 ? `${m}m ${r}s` : `${r}s`;
}

export function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 14,
  },
  statCard: {
    flex: 1,
    gap: 2,
  },
  statValue: { fontSize: 22, fontWeight: "700", color: THEME.text },
  statLabel: { fontSize: 12, color: THEME.muted, fontWeight: "600" },
  statHint: { fontSize: 10, color: THEME.muted },
  badge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: { fontSize: 10, fontWeight: "700", textTransform: "capitalize" },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: THEME.text,
    marginBottom: 8,
    marginTop: 4,
  },
  centered: { alignItems: "center", justifyContent: "center", padding: 32, gap: 8 },
  muted: { fontSize: 13, color: THEME.muted, textAlign: "center" },
  errorCard: { borderColor: "#fecdd3", backgroundColor: "#fff1f2", margin: 16 },
  errorText: { color: THEME.rose, fontSize: 13, textAlign: "center" },
  retryText: { color: THEME.indigo, fontWeight: "600", marginTop: 6 },
  emptyTitle: { fontSize: 15, fontWeight: "600", color: THEME.text },
});
