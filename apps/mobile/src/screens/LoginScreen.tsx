import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";
import { SUPABASE_CONFIG_ERROR, SUPABASE_URL, isSupabaseConfigured } from "../lib/config";
import { friendlyAuthError } from "../lib/errors";

export function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    if (!isSupabaseConfigured) {
      setError(SUPABASE_CONFIG_ERROR);
      return;
    }
    const cleanEmail = email.trim();
    const cleanPassword = password.trim();
    if (!cleanEmail || !cleanPassword) {
      setError("Enter your email address and password.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: cleanPassword,
      });
      if (authError) setError(friendlyAuthError(authError));
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.brandRow}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>◈</Text>
        </View>
        <View>
          <Text style={styles.brandName}>AVA</Text>
          <Text style={styles.brandSub}>Bangla AI Calling Agent</Text>
        </View>
      </View>

      <View style={styles.formCard}>
        <Text style={styles.heading}>Sign in</Text>
        <Text style={styles.subheading}>Use the administrator account created by the seed script.</Text>

        {!isSupabaseConfigured ? (
          <Text style={styles.configError}>{SUPABASE_CONFIG_ERROR}</Text>
        ) : null}

        <Text style={styles.label}>Email address</Text>
        <TextInput
          style={styles.input}
          placeholder="admin@example.com"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <Text style={styles.label}>Password</Text>
        <View style={styles.passwordRow}>
          <TextInput
            style={[styles.input, styles.passwordInput]}
            placeholder="••••••••"
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
            textContentType="password"
            value={password}
            onChangeText={setPassword}
          />
          <TouchableOpacity
            style={styles.showButton}
            onPress={() => setShowPassword((visible) => !visible)}
            accessibilityRole="button"
          >
            <Text style={styles.showButtonText}>{showPassword ? "Hide" : "Show"}</Text>
          </TouchableOpacity>
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <TouchableOpacity
          style={[styles.button, !isSupabaseConfigured && styles.buttonDisabled]}
          onPress={() => void signIn()}
          disabled={loading || !isSupabaseConfigured}
        >
          <Text style={styles.buttonText}>{loading ? "Signing in…" : "Sign in to dashboard"}</Text>
        </TouchableOpacity>

        <Text style={styles.hint}>Public sign-up is disabled. Create users from Supabase Auth or run npm run seed.</Text>
        {isSupabaseConfigured ? (
          <Text style={styles.hint}>Project: {SUPABASE_URL.replace(/^https:\/\//, "")}</Text>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc", justifyContent: "center", padding: 24 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 24 },
  logo: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: "#4f46e5",
    alignItems: "center",
    justifyContent: "center",
  },
  logoText: { color: "white", fontSize: 22, fontWeight: "700" },
  brandName: { fontSize: 22, fontWeight: "800", color: "#0f172a" },
  brandSub: { fontSize: 13, color: "#64748b" },
  formCard: {
    backgroundColor: "white",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 20,
    gap: 6,
  },
  heading: { fontSize: 24, fontWeight: "800", color: "#0f172a", marginBottom: 2 },
  subheading: { fontSize: 13, color: "#64748b", marginBottom: 12 },
  label: { fontSize: 12, fontWeight: "600", color: "#334155", marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    backgroundColor: "white",
  },
  passwordRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  passwordInput: { flex: 1 },
  showButton: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#f8fafc",
  },
  showButtonText: { fontSize: 12, fontWeight: "700", color: "#4f46e5" },
  error: { color: "#e11d48", fontSize: 12, marginTop: 8 },
  configError: {
    color: "#b45309",
    backgroundColor: "#fffbeb",
    borderColor: "#fde68a",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    fontSize: 12,
    marginTop: 4,
    marginBottom: 4,
  },
  button: {
    backgroundColor: "#4f46e5",
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 14,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: "white", fontWeight: "700", fontSize: 15 },
  hint: { fontSize: 11, color: "#94a3b8", textAlign: "center", marginTop: 12 },
});
