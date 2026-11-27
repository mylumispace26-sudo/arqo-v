import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient(options?: { timeoutMs?: number }) {
  const cookieStore = await cookies();

  const fetchWithTimeout: typeof fetch | undefined = options?.timeoutMs
    ? async (input, init) => {
        const timeoutSignal = AbortSignal.timeout(options.timeoutMs!);
        const signal = init?.signal
          ? AbortSignal.any([init.signal, timeoutSignal])
          : timeoutSignal;
        return fetch(input, { ...init, signal });
      }
    : undefined;

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(fetchWithTimeout ? { global: { fetch: fetchWithTimeout } } : {}),
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Server components cannot write cookies; auth actions can.
          }
        },
      },
    },
  );
}
