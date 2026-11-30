import "server-only";
// The service-role key (A-91, A-109: SUPABASE_SECRET_KEY) — read here and
// nowhere else, and imported only by Server Actions ("use server" files). A
// test holds that no client component reaches this module (order row 33). In
// the database the key opens app.auth_user_link alone (A-114, A-118).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { WaxClient } from "@waxworks/contracts";
import { createSupabaseWaxClient } from "@waxworks/contracts/supabase";
import type { AdminResult, AuthAdminPort } from "@/lib/auth/admin-port";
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

/** The class of an Auth error (A-93): its code where Auth gives one, else its name — never its message. */
function errorClass(error: { code?: string | undefined; name?: string | undefined; status?: number | undefined }): string {
  return error.code ?? (error.status ? `${error.name ?? "auth_error"}_${error.status}` : (error.name ?? "auth_error"));
}

/**
 * A-91's Auth admin calls under the service-role key, for the Server Actions
 * only. `redirectTo` is the accept page on the product's own origin (E-01 d35,
 * A-116), where every invite and re-enrolment link lands.
 */
export function serviceAuthAdmin(redirectTo: string): AuthAdminPort {
  return authAdminOver(serviceSupabase, publicSupabaseEnv, redirectTo);
}

/**
 * The same calls over a service-role client and public config the caller
 * supplies — the integration suite's seam onto the local stack (A-126), so no
 * test names the key's variable; production reaches it only through
 * serviceAuthAdmin above.
 */
export function authAdminOver(service: () => SupabaseClient, env: () => { url: string; publishableKey: string }, redirectTo: string): AuthAdminPort {
  const admin = () => service().auth.admin;
  const fail = (e: Parameters<typeof errorClass>[0]): AdminResult<never> => ({ ok: false, errorClass: errorClass(e) });
  const guard = async <T extends object>(run: () => Promise<AdminResult<T>>): Promise<AdminResult<T>> => {
    try {
      return await run();
    } catch (e) {
      return { ok: false, errorClass: e instanceof Error ? e.name : "unreachable" };
    }
  };
  return {
    invite: (email) => guard(async () => {
      const { data, error } = await admin().inviteUserByEmail(email, { redirectTo });
      return error || !data.user ? fail(error ?? { name: "no_user" }) : { ok: true, authUserId: data.user.id };
    }),
    sendRecovery: (email) => guard(async () => {
      const { error } = await service().auth.resetPasswordForEmail(email, { redirectTo });
      return error ? fail(error) : { ok: true };
    }),
    createUser: (email, password) => guard(async () => {
      const { data, error } = await admin().createUser({ email, password, email_confirm: true });
      return error || !data.user ? fail(error ?? { name: "no_user" }) : { ok: true, authUserId: data.user.id };
    }),
    setPassword: (authUserId, password) => guard(async () => {
      const { error } = await admin().updateUserById(authUserId, { password });
      return error ? fail(error) : { ok: true };
    }),
    // O-01 d3: Auth's admin API signs out by a session's token, not by user id,
    // so the action signs the store account in with the password just set and
    // ends every session it holds (scope global) — the terminals included.
    signOutEverywhere: (email, password) => guard(async () => {
      const pub = env();
      const as = createClient(pub.url, pub.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await as.auth.signInWithPassword({ email, password });
      if (error || !data.session) return fail(error ?? { name: "no_session" });
      const out = await admin().signOut(data.session.access_token, "global");
      return out.error ? fail(out.error) : { ok: true };
    }),
    // A-169 (2): a store account just created whose first write-back was refused —
    // no row holds it, so it is deleted. Never after an invite (A-169 (1)).
    deleteUser: (authUserId) => guard(async () => {
      const { error } = await admin().deleteUser(authUserId);
      return error ? fail(error) : { ok: true };
    }),
  };
}
