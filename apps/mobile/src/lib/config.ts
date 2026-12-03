function readEnv(value: string | undefined): string {
  return (value ?? "").trim();
}

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** API base URL. On a physical device this must be your computer's LAN IP. */
export const API_URL = withoutTrailingSlash(
  readEnv(process.env.EXPO_PUBLIC_API_URL) || "http://localhost:4000",
);

export const SUPABASE_URL = withoutTrailingSlash(
  readEnv(process.env.EXPO_PUBLIC_SUPABASE_URL),
);
export const SUPABASE_ANON_KEY = readEnv(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);

const PLACEHOLDER_PATTERN = /(your[-_]?project|example\.com|placeholder|changeme|dummy|xxxxxxxx)/i;

function validateSupabaseConfig(): string | null {
  if (!SUPABASE_URL) {
    return "Supabase is not configured for this build. Set EXPO_PUBLIC_SUPABASE_URL and rebuild the app.";
  }
  if (!SUPABASE_ANON_KEY) {
    return "The Supabase anon key is missing from this build. Set EXPO_PUBLIC_SUPABASE_ANON_KEY and rebuild the app.";
  }
  if (PLACEHOLDER_PATTERN.test(SUPABASE_URL) || PLACEHOLDER_PATTERN.test(SUPABASE_ANON_KEY)) {
    return "This build uses placeholder Supabase credentials. Set the real project URL and anon key from the Supabase dashboard, then rebuild.";
  }

  let hostname = "";
  try {
    const parsed = new URL(SUPABASE_URL);
    if (parsed.protocol !== "https:") {
      return "The Supabase URL must start with https://.";
    }
    hostname = parsed.hostname;
  } catch {
    return "The Supabase URL is not a valid URL. Copy the exact Project URL from the Supabase dashboard.";
  }
  if (!hostname || !hostname.includes(".")) {
    return "The Supabase URL is not a valid hostname. Copy the exact Project URL from the Supabase dashboard.";
  }
  if (SUPABASE_ANON_KEY.length < 20) {
    return "The Supabase anon key looks invalid. Copy the anon/publishable key from the Supabase dashboard.";
  }
  return null;
}

export const SUPABASE_CONFIG_ERROR = validateSupabaseConfig();
export const isSupabaseConfigured = SUPABASE_CONFIG_ERROR === null;
