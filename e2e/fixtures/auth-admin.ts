// The seed's Auth half (A-101, A-170): the admin calls A-91's Server Actions
// make, under the local stack's secret key, and the write-back through
// `app.auth_user_link` — the one function the service role may execute (A-114).
// Every call requires the GuardedStack A-170's guard made. Errors name the
// call and Auth's answer, never the key.
import { randomUUID } from "node:crypto";
import type { GuardedStack } from "./stack";

async function call(stack: GuardedStack, path: string, body: unknown, profile?: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    apikey: stack.secretKey,
    Authorization: `Bearer ${stack.secretKey}`,
    "Content-Type": "application/json",
  };
  if (profile) headers["Content-Profile"] = profile;
  const res = await fetch(`${stack.url}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { raw: text.slice(0, 200) };
  }
  return { status: res.status, body: parsed };
}

/**
 * Auth's admin create (A-91's `createUser`). With `password` and
 * `emailConfirm`, a store account (A-170 (1)); with `id` and neither, the
 * fabricated System Administrator's Auth user (A-170 (3)), which the invite
 * below then reaches.
 */
export async function adminCreateUser(stack: GuardedStack, user: { email: string; id?: string; password?: string; emailConfirm?: boolean }): Promise<string> {
  const r = await call(stack, "/auth/v1/admin/users", {
    email: user.email,
    ...(user.id ? { id: user.id } : {}),
    ...(user.password ? { password: user.password } : {}),
    email_confirm: user.emailConfirm ?? false,
  });
  if (r.status >= 300 || typeof r.body.id !== "string") throw new Error(`Auth admin create ${user.email}: ${r.status} ${JSON.stringify(r.body)}`);
  if (user.id && r.body.id !== user.id) throw new Error(`Auth admin create ${user.email}: asked for id ${user.id}, got ${String(r.body.id)}`);
  return r.body.id;
}

/**
 * Auth's admin `generate_link` of type `invite` (A-170 (2)): creates the Auth
 * user if none holds the address, mails nothing, and answers the token the
 * accept page verifies.
 */
export async function generateInvite(stack: GuardedStack, email: string): Promise<{ authUserId: string; tokenHash: string }> {
  const r = await call(stack, "/auth/v1/admin/generate_link", { type: "invite", email });
  const props = (r.body.properties ?? {}) as Record<string, unknown>;
  const user = (r.body.user ?? r.body) as Record<string, unknown>;
  const tokenHash = (r.body.hashed_token ?? props.hashed_token) as unknown;
  if (r.status >= 300 || typeof user.id !== "string" || typeof tokenHash !== "string") {
    throw new Error(`Auth admin generate_link invite ${email}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  }
  return { authUserId: user.id, tokenHash };
}

/** A-91's write-back: `app.auth_user_link` under the service role (A-114), `user` or `store`. The request id correlates, never authorises (A-94). */
export async function authUserLink(stack: GuardedStack, kind: "user" | "store", rowId: string, authUserId: string): Promise<void> {
  const r = await call(stack, "/rest/v1/rpc/auth_user_link", { p_kind: kind, p_row_id: rowId, p_auth_user_id: authUserId, p_request_id: randomUUID() }, "app");
  if (r.status >= 300 || r.body.row_id !== rowId) throw new Error(`auth_user_link ${kind} ${rowId}: ${r.status} ${JSON.stringify(r.body)}`);
}
