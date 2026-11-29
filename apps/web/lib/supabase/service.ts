import "server-only";
// The service-role key (A-91, A-109: SUPABASE_SECRET_KEY) — read here and
// nowhere else, and imported only by Server Actions ("use server" files). A
// test holds that no client component reaches this module (order row 33). In
// the database the key opens app.auth_user_link alone (A-114, A-118).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { WaxClient } from "@waxworks/contracts";
import { createSupabaseWaxClient } from "@waxworks/contracts/supabase";
import { publicSupabaseEnv } from "./env";

function secretKey(): string {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not set in the server runtime (A-109)");
  return key;
}

function serviceSupabase(): SupabaseClient {
  return createClient(publicSupabaseEnv().url, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

/** A WaxClient on the service role, for A-91's Auth write-back (auth_user_link). */
export function serviceWaxClient(): WaxClient {
  return createSupabaseWaxClient(serviceSupabase());
}

/** How many passkeys Supabase Auth holds for an Auth user (A-117: GET /auth/v1/admin/users/{id}/passkeys). */
export async function countPasskeys(authUserId: string): Promise<number> {
  const key = secretKey();
  const res = await fetch(`${publicSupabaseEnv().url}/auth/v1/admin/users/${encodeURIComponent(authUserId)}/passkeys`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`passkey listing answered ${res.status}`);
  const body = (await res.json()) as unknown;
  if (Array.isArray(body)) return body.length;
  const list = (body as { passkeys?: unknown }).passkeys;
  return Array.isArray(list) ? list.length : 0;
}
