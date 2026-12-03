import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { apiFetch } from "../lib/api";
import { supabase } from "../lib/supabase";
import { API_URL } from "../lib/config";
import type { MeResponse } from "../lib/types";
import { Card, ErrorBox, Loading, formatCurrency } from "../components/ui";

export function ProfileScreen() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        try {
          setMe(await apiFetch<MeResponse>("/api/me"));
          setError(null);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setLoading(false);
        }
      })();
    }, []),
  );

  if (loading) return <Loading />;
  if (error || !me) return <ErrorBox message={error ?? "Unknown error"} onRetry={() => setLoading(true)} />;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Card>
        <Text style={styles.name}>{me.profile?.full_name ?? me.profile?.email ?? "User"}</Text>
        <Text style={styles.email}>{me.profile?.email}</Text>
        <View style={styles.roleBadge}>
          <Text style={styles.roleText}>{me.role.toUpperCase()}</Text>
        </View>
      </Card>

      <Card>
        <Text style={styles.rowLabel}>Wallet balance</Text>
        <Text style={styles.wallet}>
          {formatCurrency(me.wallet.balance, me.wallet.currency)}
        </Text>
      </Card>

      <Card>
        <Text style={styles.rowLabel}>API endpoint</Text>
        <Text style={styles.mono}>{API_URL}</Text>
        <Text style={styles.note}>
          On a physical phone this must be your computer's LAN IP (set EXPO_PUBLIC_API_URL in apps/mobile/.env).
        </Text>
      </Card>

      <TouchableOpacity
        style={styles.signOut}
        onPress={() => void supabase.auth.signOut()}
      >
        <Text style={styles.signOutText}>Sign out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  content: { padding: 16, gap: 12 },
  name: { fontSize: 18, fontWeight: "800", color: "#0f172a" },
  email: { fontSize: 13, color: "#64748b", marginTop: 2 },
  roleBadge: {
    alignSelf: "flex-start",
    backgroundColor: "#eef2ff",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginTop: 8,
  },
  roleText: { color: "#4f46e5", fontSize: 11, fontWeight: "800" },
  rowLabel: { fontSize: 12, fontWeight: "600", color: "#334155" },
  wallet: { fontSize: 22, fontWeight: "800", color: "#059669", marginTop: 4 },
  mono: { fontSize: 13, color: "#0f172a", fontFamily: "monospace", marginTop: 4 },
  note: { fontSize: 11, color: "#94a3b8", marginTop: 6 },
  signOut: {
    backgroundColor: "#fff1f2",
    borderColor: "#fecdd3",
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
  },
  signOutText: { color: "#e11d48", fontWeight: "700" },
});
