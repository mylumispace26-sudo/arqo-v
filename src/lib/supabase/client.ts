"use client";

import { createBrowserClient } from "@supabase/ssr";

export function createClient(options?: { timeoutMs?: number }) {
  const fetchWithTimeout: typeof fetch | undefined = options?.timeoutMs
    ? async (input, init) => {
        const timeoutSignal = AbortSignal.timeout(options.timeoutMs!);
        const signal = init?.signal
          ? AbortSignal.any([init.signal, timeoutSignal])
          : timeoutSignal;
        return fetch(input, { ...init, signal });
      }
    : undefined;

  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    fetchWithTimeout ? { global: { fetch: fetchWithTimeout } } : undefined,
  );
}
