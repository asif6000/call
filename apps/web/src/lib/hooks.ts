"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";

export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path));
  const [error, setError] = useState<Error | null>(null);
  const requestId = useRef(0);

  const refetch = useCallback(async () => {
    if (!path) {
      setLoading(false);
      return;
    }
    const current = ++requestId.current;
    setLoading(true);
    try {
      const result = await apiFetch<T>(path);
      if (current === requestId.current) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (current === requestId.current) {
        setError(err as Error);
      }
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { data, loading, error, refetch, setData };
}

export function useDebouncedValue<T>(value: T, delayMs = 400): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
