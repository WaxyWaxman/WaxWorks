// A-173 (1): a record no screen shows is read AS THE ACTING PRINCIPAL — a GET to
// PostgREST with that principal's own session token and the publishable key, over
// a fixed list of tables, never a write. What row-level security shows the
// principal here is what a later screen will show it (A-118). An absence beyond
// what RLS shows is not this fixture's to prove (A-173 consequence 2): that is a
// templated read in stack.ts.
import type { BrowserContext } from "@playwright/test";
import { ORIGIN, sessionCookieName, type GuardedStack } from "./stack";

/** The tables a spec may read through a principal's session. Add one here, never at a call site. */
export const RECORD_TABLES = [
  "organizations",
  "stores",
  "users",
  "store_assignments",
  "terminals",
  "store_settings",
  "settings_log",
  "tender_types",
  "review_flags",
  "pin_refusals",
  "pin_line_closures",
] as const;
export type RecordTable = (typeof RECORD_TABLES)[number];

/**
 * The session's access token, from the @supabase/ssr cookie the product set
 * (chunked, base64url-encoded). #335 review C3: the cookie must carry the name
 * Supabase gives the guarded stack's URL; any other means the server on :3000
 * talks to another Supabase. Read it after a page load, so the product has
 * refreshed a saved session's token.
 */
export async function sessionToken(ctx: BrowserContext, stack: GuardedStack): Promise<string> {
  const name = sessionCookieName(stack.url);
  const chunk = (n: string) => Number(/\.(\d+)$/.exec(n)?.[1] ?? -1);
  const cookies = await ctx.cookies(ORIGIN);
  const parts = cookies.filter((c) => c.name === name || new RegExp(`^${name}\\.\\d+$`).test(c.name)).sort((a, b) => chunk(a.name) - chunk(b.name));
  if (!parts.length) {
    const others = cookies.filter((c) => /^sb-.+-auth-token/.test(c.name)).map((c) => c.name);
    throw new Error(
      others.length
        ? `the product set ${others.join(", ")}, not ${name}: the server on ${ORIGIN} is using another Supabase than the guarded stack (${stack.url})`
        : `no Supabase session cookie (${name}) was set on ${ORIGIN}`,
    );
  }
  const raw = decodeURIComponent(parts.map((c) => c.value).join(""));
  const json = raw.startsWith("base64-") ? Buffer.from(raw.slice("base64-".length), "base64url").toString("utf8") : raw;
  const token = (JSON.parse(json) as { access_token?: string }).access_token ?? "";
  if (!token) throw new Error(`the session cookie ${name} carries no access token`);
  return token;
}

/** A token's claims, decoded and not verified: what the session says it is. */
export const tokenClaims = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;

/**
 * A PostgREST GET of `table` as the principal whose token this is. `filter` is
 * PostgREST's own query syntax (`{ id: "eq.<uuid>" }`). Returns the rows RLS
 * shows that principal; a refused read throws.
 */
export async function readAs<T = Record<string, unknown>>(stack: GuardedStack, token: string, table: RecordTable, filter: Record<string, string> = {}): Promise<T[]> {
  if (!(RECORD_TABLES as readonly string[]).includes(table)) throw new Error(`A-173 (1): ${table} is not on the fixed list of record tables`);
  const query = new URLSearchParams({ select: "*", ...filter });
  const res = await fetch(`${stack.url}/rest/v1/${table}?${query}`, {
    method: "GET",
    headers: { apikey: stack.publishableKey, authorization: `Bearer ${token}`, accept: "application/json" },
  });
  if (!res.ok) throw new Error(`GET ${table} as the session answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T[];
}
