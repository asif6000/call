import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config";
import { ConfigurationError } from "./errors";

let client: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (!config.supabase.configured) {
    throw new ConfigurationError(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  if (!client) {
    client = createClient(config.supabase.url!, config.supabase.serviceRoleKey!, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: { "x-application-name": "voicebridge-api" },
      },
    });
  }
  return client;
}

/** Untyped database handle for dynamic table access. */
export function db(): any {
  return getSupabaseAdmin() as any;
}
