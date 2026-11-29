// The browser's Supabase client: the session in cookies (@supabase/ssr), so the
// accept page's Server Action can verify the same session (A-117). Passkeys are
// Supabase's experimental API (E-01 d33's accepted consequence; A-126).
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicSupabaseEnv } from "./env";

export function createBrowserSupabase(): SupabaseClient {
  const { url, publishableKey } = publicSupabaseEnv();
  return createBrowserClient(url, publishableKey, { auth: { experimental: { passkey: true } } });
}
