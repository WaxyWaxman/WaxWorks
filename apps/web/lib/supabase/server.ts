// The request's Supabase client on the server, reading the session from the
// cookies the browser client wrote. Used to verify who calls a Server Action.
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { WaxClient } from "@waxworks/contracts";
import { createSupabaseWaxClient } from "@waxworks/contracts/supabase";
import { publicSupabaseEnv } from "./env";

export async function createRequestSupabase(): Promise<SupabaseClient> {
  const { url, publishableKey } = publicSupabaseEnv();
  const store = await cookies();
  return createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        for (const c of list) store.set(c.name, c.value, c.options);
      },
    },
  });
}

/**
 * The caller's own WaxClient on the server, for A-91's Server Actions: the
 * definer function reads the session from this request's cookies, so it sees
 * who is calling exactly as a call from the browser would (A-87).
 */
export async function requestWaxClient(): Promise<WaxClient> {
  return createSupabaseWaxClient(await createRequestSupabase());
}
