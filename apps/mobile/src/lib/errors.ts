const NETWORK_HINTS = [
  "unknownhost",
  "unable to resolve host",
  "network request failed",
  "fetch failed",
  "failed to fetch",
  "network error",
  "enetunreach",
  "econnrefused",
  "econnreset",
  "etimedout",
  "timed out",
  "timeout",
  "socket",
  "ssl",
  "certificate",
];

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) {
    const value = (error as { message?: unknown }).message;
    if (typeof value === "string") return value;
  }
  return "";
}

function isNetworkError(message: string): boolean {
  const lower = message.toLowerCase();
  return NETWORK_HINTS.some((hint) => lower.includes(hint));
}

export function friendlyAuthError(error: unknown): string {
  const message = messageOf(error);
  const lower = message.toLowerCase();

  if (isNetworkError(message)) {
    return "Cannot reach the Supabase server. Check your internet connection and make sure this app was built with the correct Supabase project URL.";
  }
  if (lower.includes("invalid login credentials")) {
    return "Incorrect email or password.";
  }
  if (lower.includes("email not confirmed")) {
    return "This email is not confirmed yet. Confirm it in Supabase Auth, then try again.";
  }
  if (lower.includes("invalid api key") || lower.includes("no api key")) {
    return "The Supabase anon key does not match this project. Update EXPO_PUBLIC_SUPABASE_ANON_KEY and rebuild.";
  }
  if (lower.includes("supabaseurl is required") || lower.includes("supabasekey is required")) {
    return "Supabase is not configured for this build. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY, then rebuild.";
  }
  return message || "Sign-in failed. Please try again.";
}

export function friendlyApiError(error: unknown): string {
  const message = messageOf(error);
  if (isNetworkError(message)) {
    return "Cannot reach the API server. Check your internet connection and the API URL in this app's configuration.";
  }
  return message || "The request failed. Please try again.";
}
