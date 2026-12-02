// A-170's guard and the local stack, as A-171 amends it.
//
// Everything the setup knows about the database comes from here:
//   - the API URL and keys, read ONLY from `supabase status` — never from an
//     environment variable or a file (A-170) — and refused unless loopback;
//   - the seeded rows, read as `postgres` through the local CLI in a read-only
//     transaction, because A-118 bars the secret key from tables (A-170);
//   - A-171's one table write, `openSysadminWindow`, the only write in e2e/.
// Every call that touches the stack takes a `GuardedStack`, which only
// `checkTarget` (through `guard()` or the config's web server) can make.
// The CLI technique is tests/auth/harness.ts's (A-126); e2e/ is its own package
// (A-85), so it is restated here rather than imported across members.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The WebAuthn origin (config.toml: rp_id `localhost`, rp_origins, site_url). A-170: the base URL must be exactly this. */
export const ORIGIN = "http://localhost:3000";

/** The fabricated System Administrator's fixed id (seed.sql, A-110). */
export const SYSADMIN_AUTH_USER_ID = "00000000-0000-4000-8000-5eed00000001";

export interface LocalStack {
  url: string;
  publishableKey: string;
  secretKey: string;
  /**
   * The local mail container's web API (Mailpit), as `supabase status` names it,
   * or null when the stack was started without it (`-x mailpit`). A-170: the e2e
   * stack runs it, and a row that drives a product act sending email reads the
   * delivered message from it (fixtures/mail.ts).
   */
  mailUrl: string | null;
}

declare const guarded: unique symbol;
/** A stack that has passed A-170's guard. Only `checkTarget` makes one. */
export type GuardedStack = LocalStack & { readonly [guarded]: true };

/**
 * Which Supabase project directory the CLI reads — the repository root unless
 * E2E_SUPABASE_WORKDIR names a copy (a scratch stack on other ports). It picks
 * a local project; it never supplies a URL or key, and the guard still refuses
 * anything the CLI reports that is not loopback.
 */
const workdir = () => process.env.E2E_SUPABASE_WORKDIR ?? join(__dirname, "..", "..");

/**
 * The CLI's command line. On Windows the CLI is a shim only a shell resolves,
 * so it runs as one command line; an argument cmd.exe would interpret is
 * refused, not escaped (tests/auth/harness.ts, M-04 D M1 findings 39, 61, 71).
 */
function cli(args: string[]): { command: string; args: string[]; shell: boolean } {
  const all = ["--workdir", workdir(), ...args];
  if (process.platform !== "win32") return { command: "supabase", args: all, shell: false };
  for (const a of all) {
    if (/["%^&|<>!\r\n]/.test(a) || a.endsWith("\\")) throw new Error(`e2e setup: refused to pass ${JSON.stringify(a)} through cmd.exe`);
  }
  return { command: ["supabase", ...all.map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(" "), args: [], shell: true };
}

/**
 * One CLI run. A read runs with PGOPTIONS making every transaction read-only
 * (#335 review C6), and is retried if the Windows wrapper crashed before running
 * it; a write runs without it and is never retried (harness.ts finding 8).
 */
function supabase(args: string[], kind: "read" | "write"): string {
  const c = cli(args);
  const env = { ...process.env };
  if (kind === "read") env.PGOPTIONS = "-c default_transaction_read_only=on";
  else delete env.PGOPTIONS;
  for (let attempt = 1; ; attempt++) {
    const run = spawnSync(c.command, c.args, { encoding: "utf8", shell: c.shell, env, maxBuffer: 16 * 1024 * 1024 });
    if (run.status === 0) return run.stdout;
    const output = `${run.stdout ?? ""} ${run.stderr ?? ""}`;
    const crashed = process.platform === "win32" && /PlatformError/.test(output) && !/SQLSTATE/.test(output);
    if (kind === "read" && crashed && attempt < 3) continue;
    throw new Error(`supabase ${args.slice(0, 2).join(" ")} failed: ${output.trim()}`);
  }
}

/** Whether a URL's host is the loopback interface. */
export function isLoopback(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return host === "localhost" || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host);
}

/** The running local stack, from `supabase status` and nothing else (A-170). Throws if none runs. */
export function localStack(): LocalStack {
  const out = supabase(["status", "-o", "json"], "read");
  const json = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) as Record<string, string | undefined>;
  const url = json.API_URL;
  const publishableKey = json.PUBLISHABLE_KEY;
  const secretKey = json.SECRET_KEY;
  if (!url || !publishableKey || !secretKey) throw new Error("`supabase status` gave no API_URL or keys — is the local stack running (`supabase start`)?");
  return { url, publishableKey, secretKey, mailUrl: json.MAILPIT_URL || json.INBUCKET_URL || null };
}

/**
 * A-170's guard as one predicate, used by the setup (`guard`) and by the
 * config's web server (#335 review C4). PLAYWRIGHT_BASE_URL is checked first,
 * so a wrong target reads no stack and no key; then the stack `supabase status`
 * reports must be loopback.
 */
export function checkTarget(base: string | undefined, readStack: () => LocalStack): { ok: true; stack: GuardedStack } | { ok: false; reason: string } {
  if (base !== ORIGIN) {
    return { ok: false, reason: `PLAYWRIGHT_BASE_URL must be exactly ${ORIGIN}, the WebAuthn origin the local stack trusts; it is ${base === undefined ? "unset" : JSON.stringify(base)}.` };
  }
  let stack: LocalStack;
  try {
    stack = readStack();
  } catch (e) {
    return { ok: false, reason: `no local stack: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!isLoopback(stack.url)) {
    return { ok: false, reason: `\`supabase status\` reports an API URL that is not loopback (${stack.url}). The setup runs against the local stack only.` };
  }
  // The mail container is read by URL too (fixtures/mail.ts), so it is held to the same rule.
  if (stack.mailUrl !== null && !isLoopback(stack.mailUrl)) {
    return { ok: false, reason: `\`supabase status\` reports a mail URL that is not loopback (${stack.mailUrl}). The suite reads the local mail container only.` };
  }
  return { ok: true, stack: stack as GuardedStack };
}

/** The guard, first, before any read or write: the setup's only way to a `GuardedStack`. */
export function guard(): GuardedStack {
  const t = checkTarget(process.env.PLAYWRIGHT_BASE_URL, localStack);
  if (!t.ok) throw new Error(`e2e setup REFUSED (A-170): ${t.reason}`);
  return t.stack;
}

/**
 * The name @supabase/ssr gives the session cookie for a Supabase URL — its
 * default storage key, `sb-<first label of the host>-auth-token`. For a local
 * stack that is `sb-127-auth-token` or `sb-localhost-auth-token`: it tells the
 * host apart, not the port.
 */
export function sessionCookieName(stackUrl: string): string {
  return `sb-${new URL(stackUrl).hostname.split(".")[0]}-auth-token`;
}

/**
 * `supabase db query --output-format json` prints a bare array (CI, a plain
 * shell), `{boundary, rows, warning}` when the CLI detects an agent, or a
 * command tag for a statement with no result set (harness.ts parseQueryOutput).
 * Anything else — the CLI's `{"_tag":"Error"}` included — throws.
 */
function parseRows<T>(out: string): T[] {
  const text = out.trim();
  if (/^[A-Z]+( [A-Z]+)*( \d+)*$/.test(text)) return [];
  const json: unknown = JSON.parse(text);
  if (Array.isArray(json)) return json as T[];
  if (json && typeof json === "object" && Array.isArray((json as { rows?: unknown }).rows)) return (json as { rows: T[] }).rows;
  throw new Error(`supabase db query printed neither rows nor a command tag: ${text.slice(0, 300)}`);
}

function query<T>(statement: string, kind: "read" | "write"): T[] {
  const dir = mkdtempSync(join(tmpdir(), "wx-e2e-"));
  const file = join(dir, "q.sql");
  try {
    writeFileSync(file, statement, "utf8");
    return parseRows<T>(supabase(["db", "query", "--local", "--output-format", "json", "-f", file], kind));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** ONE statement as `postgres` against the guarded local database, in a read-only transaction (A-170: reads seeded row ids). */
export function read<T = Record<string, unknown>>(_guarded: GuardedStack, statement: string): T[] {
  return query<T>(statement, "read");
}

/** The seeded Organizations and Stores by name (seed.sql; M1-seed-3 for A-173 (3)'s second Organization and Store). */
export const SEEDED_ORGANIZATIONS = { dev: "WaxWorks Dev", other: "WaxWorks Other" } as const;
export const SEEDED_STORES = { seed: "Seed Records", annex: "Seed Records Annex", other: "Other Records" } as const;

export interface SeededIds {
  organizations: Record<keyof typeof SEEDED_ORGANIZATIONS, string>;
  stores: Record<keyof typeof SEEDED_STORES, { id: string; storeNumber: number; orgId: string }>;
}

/**
 * A-173 (1), (3): the seeded Organizations' and Stores' ids, by name, through
 * A-170's read channel. Templated: a spec passes no SQL, only takes the result.
 * The seed's Organizations are the ones whose creation entry names the
 * fabricated System Administrator (0060_seed.test.sql's rule), so a worker-scoped
 * Organization with a colliding name is never picked. Throws unless every one is
 * found exactly once.
 */
export function seededIds(stack: GuardedStack): SeededIds {
  const orgNames = Object.values(SEEDED_ORGANIZATIONS).map((n) => `'${n}'`).join(", ");
  const storeNames = Object.values(SEEDED_STORES).map((n) => `'${n}'`).join(", ");
  const rows = read<{ kind: "org" | "store"; name: string; id: string; store_number: number | null; org_id: string }>(
    stack,
    `with seeded as (
  select o.id, o.name from public.organizations o
   where o.name in (${orgNames})
     and o.log -> 0 ->> 'action' = 'organization_created'
     and (o.log -> 0 ->> 'actor_user_id')::uuid = '${SYSADMIN_AUTH_USER_ID}'
)
select 'org' as kind, s.name, s.id::text as id, null::int as store_number, s.id::text as org_id from seeded s
union all
select 'store', t.trading_name, t.id::text, t.store_number, t.org_id::text
  from public.stores t join seeded s on s.id = t.org_id
 where t.trading_name in (${storeNames})`,
  );
  const one = <T>(kind: "org" | "store", name: string, pick: (r: (typeof rows)[number]) => T): T => {
    const hit = rows.filter((r) => r.kind === kind && r.name === name);
    if (hit.length !== 1) throw new Error(`e2e: the seeded ${kind === "org" ? "Organization" : "Store"} "${name}" was found ${hit.length} times; is this stack seeded from supabase/seed.sql (M1-seed-3)?`);
    return pick(hit[0]!);
  };
  const map = <K extends string, T>(names: Record<K, string>, f: (n: string) => T) =>
    Object.fromEntries(Object.entries<string>(names).map(([k, n]) => [k, f(n)])) as Record<K, T>;
  return {
    organizations: map(SEEDED_ORGANIZATIONS, (n) => one("org", n, (r) => r.id)),
    stores: map(SEEDED_STORES, (n) => one("store", n, (r) => ({ id: r.id, storeNumber: Number(r.store_number), orgId: r.org_id }))),
  };
}

/** The hand-set window's length (A-143: one hour, opened while the person is present). */
const SYSADMIN_WINDOW = "1 hour";

/**
 * A-171 — the one table write e2e/ makes: the fabricated System Administrator's
 * `enrolment_open_until`, as `postgres`, on the local stack only. It requires a
 * `GuardedStack`, so it cannot be called before the guard has passed, and names
 * the row by its fixed id. Not cleared afterwards (A-170 consequence 6, A-171 (2));
 * no write-back (A-143).
 */
export function openSysadminWindow(_guarded: GuardedStack): void {
  const sql = `update public.system_administrators set enrolment_open_until = now() + interval '${SYSADMIN_WINDOW}' where auth_user_id = '${SYSADMIN_AUTH_USER_ID}' and active returning auth_user_id`;
  const rows = query<{ auth_user_id: string }>(sql, "write");
  if (rows.length !== 1) throw new Error("e2e setup: the fabricated System Administrator row (seed.sql, A-110) is missing or inactive; was this stack seeded?");
}
