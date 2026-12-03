"use client";

import { apiBaseUrl } from "./env";
import { getSupabaseBrowserClient } from "./supabase/client";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function authHeaders(): Promise<Headers> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    throw new ApiError(
      503,
      "SUPABASE_NOT_CONFIGURED",
      "Supabase is not configured in the web app environment.",
    );
  }
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session) {
    if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
    throw new ApiError(401, "UNAUTHORIZED", "Your session has expired. Please sign in again.");
  }
  const headers = new Headers();
  headers.set("Authorization", `Bearer ${session.access_token}`);
  return headers;
}

function buildHeaders(base: Headers, init?: RequestInit): Headers {
  const headers = new Headers(base);
  const incoming = new Headers(init?.headers);
  incoming.forEach((value, key) => headers.set(key, value));
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

async function parseError(response: Response): Promise<ApiError> {
  let message = `Request failed with status ${response.status}`;
  let code = "REQUEST_FAILED";
  let details: unknown;
  try {
    const body = await response.json();
    message = body?.error?.message ?? message;
    code = body?.error?.code ?? code;
    details = body?.error?.details;
  } catch {
    // non-JSON error
  }
  if (response.status === 401 && typeof window !== "undefined") {
    if (!window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
  }
  return new ApiError(response.status, code, message, details);
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = buildHeaders(await authHeaders(), init);
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      `Cannot reach the API at ${apiBaseUrl}. Check that the backend is running and NEXT_PUBLIC_API_URL is correct.`,
    );
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return null as T;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("json")) return (await response.text()) as T;
  return (await response.json()) as T;
}

export async function apiBlob(
  path: string,
  init: RequestInit = {},
): Promise<{ blob: Blob; headers: Headers }> {
  const headers = buildHeaders(await authHeaders(), init);
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", `Cannot reach the API at ${apiBaseUrl}`);
  }
  if (!response.ok) throw await parseError(response);
  return { blob: await response.blob(), headers: response.headers };
}
