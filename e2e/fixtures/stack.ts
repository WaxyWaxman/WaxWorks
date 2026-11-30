// A-170's guard and the local stack, as A-171 amends it.
//
// Everything the setup knows about the database comes from here:
//   - the API URL and keys, read ONLY from `supabase status` — never from an
//     environment variable or a file (A-170) — and refused unless loopback;
//   - the seeded rows, read as `postgres` through the local CLI, because A-118
//     bars the secret key from tables (A-170);
//   - A-171's one table write, `openSysadminWindow`, the only write in e2e/.
// The technique is tests/auth/harness.ts's (A-126); e2e/ is its own package
// (A-85), so it is restated here rather than imported across members.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The WebAuthn origin (config.toml: rp_id `localhost`, rp_origins, site_url). A-170: the base URL must be exactly this. */
export const ORIGIN = "http://localhost:3000";

/** The fabricated System Administrator's fixed id (seed.sql, A-110). */
export const SYSADMIN_AUTH_USER_ID = "00000000-0000-0000-5eed-000000000001";

/**
 * Which Supabase project directory the CLI reads — the repository root unless
 * E2E_SUPABASE_WORKDIR names a copy (a scratch stack on other ports). It picks
 * a local project; it never supplies a URL or key, and the guard still refuses
 * anything the CLI reports that is not loopback.
 */
const workdir = process.env.E2E_SUPABASE_WORKDIR ?? join(__dirname, "..", "..");

/**
 * The CLI's command line. On Windows the CLI is a shim only a shell resolves,
 * so it runs as one command line; an argument cmd.exe would interpret is
 * refused, not escaped (tests/auth/harness.ts, M-04 D M1 findings 39, 61, 71).
 */
function cli(args: string[]): { command: string; args: string[]; shell: boolean } {
  const all = ["--workdir", workdir, ...args];
  if (process.platform !== "win32") return { command: "supabase", args: all, shell: false };
  for (const a of all) {
    if (/["%^&|<>!\r\n]/.test(a) || a.endsWith("\\")) throw new Error(`e2e setup: refused to pass ${JSON.stringify(a)} through cmd.exe`);
  }
  return { command: ["supabase", ...all.map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(" "), args: [], shell: true };
}

/** One CLI run. A read that the Windows wrapper crashed before running is retried; a write never is (harness.ts finding 8). */
function supabase(args: string[], kind: "read" | "write"): string {
  const c = cli(args);
  for (let attempt = 1; ; attempt++) {
    const run = spawnSync(c.command, c.args, { encoding: "utf8", shell: c.shell, maxBuffer: 16 * 1024 * 1024 });
    if (run.status === 0) return run.stdout;
    const output = `${run.stdout ?? ""} ${run.stderr ?? ""}`;
    const crashed = process.platform === "win32" && /PlatformError/.test(output) && !/SQLSTATE/.test(output);
    if (kind === "read" && crashed && attempt < 3) continue;
    throw new Error(`supabase ${args.slice(0, 2).join(" ")} failed: ${output.trim()}`);
  }
}

export interface LocalStack {
  url: string;
  publishableKey: string;
  secretKey: string;
  /** The mail container's web API, or null when the stack runs without it. */
  mailUrl: string | null;
}

/** Whether a URL's host is the loopback interface. */
export function isLoopback(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return host === "localhost" || host === "[::1]" || host === "::1" || /^127(\.\d{1,3}){3}$/.test(host);
}

/** The running local stack, from `supabase status` and nothing else (A-170). Throws if none runs. */
export function localStack(): LocalStack {
  const out = supabase(["status", "-o", "json"], "read");
  const json = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) as Record<string, string | undefined>;
  const url = json.API_URL;
  const publishableKey = json.PUBLISHABLE_KEY;
  const secretKey = json.SECRET_KEY;
  if (!url || !publishableKey || !secretKey) throw new Error("e2e setup: `supabase status` gave no API_URL or keys — is the local stack running (`supabase start`)?");
  return { url, publishableKey, secretKey, mailUrl: json.MAILPIT_URL || json.INBUCKET_URL || null };
}

/**
 * A-170's guard — first, before any read or write. Refuses unless the stack
 * `supabase status` reports is loopback and PLAYWRIGHT_BASE_URL is exactly the
 * WebAuthn origin.
 */
export function guard(): LocalStack {
  const base = process.env.PLAYWRIGHT_BASE_URL;
  if (base !== ORIGIN) {
    throw new Error(`e2e setup REFUSED (A-170): PLAYWRIGHT_BASE_URL must be exactly ${ORIGIN}, the WebAuthn origin the local stack trusts; it is ${base === undefined ? "unset" : JSON.stringify(base)}.`);
  }
  const stack = localStack();
  if (!isLoopback(stack.url)) {
    throw new Error(`e2e setup REFUSED (A-170): \`supabase status\` reports an API URL that is not loopback (${stack.url}). The setup runs against the local stack only.`);
  }
  return stack;
}

/**
 * `supabase db query --output-format json` prints a bare array (CI, a plain
 * shell), `{boundary, rows, warning}` when the CLI detects an agent, or a
 * command tag for a statement with no result set (harness.ts parseQueryOutput).
 */
function parseRows<T>(out: string): T[] {
  const text = out.trim();
  if (/^[A-Z]+( [A-Z]+)*( \d+)*$/.test(text)) return [];
  const json: unknown = JSON.parse(text);
  if (Array.isArray(json)) return json as T[];
  if (json && typeof json === "object" && Array.isArray((json as { rows?: unknown }).rows)) return (json as { rows: T[] }).rows;
  throw new Error(`supabase db query printed neither rows nor a command tag: ${text.slice(0, 200)}`);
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

/** ONE `select` as `postgres` against the local database (A-170: reads seeded row ids). Never a statement with an effect. */
export function read<T = Record<string, unknown>>(statement: string): T[] {
  if (!/^\s*select\b/i.test(statement)) throw new Error("e2e setup: read() runs a select and nothing else");
  return query<T>(statement, "read");
}

/** The hand-set window's length (A-143: one hour, opened while the person is present). */
const SYSADMIN_WINDOW = "1 hour";

/**
 * A-171 — the one table write e2e/ makes: the fabricated System Administrator's
 * `enrolment_open_until`, as `postgres`, on the local stack only. Takes the
 * guard's result so it cannot be called before the guard has run, and names the
 * row by its fixed id. Not cleared afterwards (A-170 consequence 6, A-171 (2));
 * no write-back (A-143).
 */
export function openSysadminWindow(_guarded: LocalStack): void {
  const rows = query<{ auth_user_id: string }>(
    `update public.system_administrators set enrolment_open_until = now() + interval '${SYSADMIN_WINDOW}' where auth_user_id = '${SYSADMIN_AUTH_USER_ID}' and active returning auth_user_id`,
    "write",
  );
  if (rows.length !== 1) throw new Error("e2e setup: the fabricated System Administrator row (seed.sql, A-110) is missing or inactive; was this stack seeded?");
}
