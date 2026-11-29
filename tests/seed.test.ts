// M1 seed (D) — the seed file read as text (docs/build/orders/M1-seed.md rows 1, 5, 12).
// What the seed leaves in the database is supabase/tests/0060_seed.test.sql's.
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const raw = readFileSync(join(root, "supabase/seed.sql"), "utf8");
/** The seed with its comments removed — what Postgres runs. */
const code = raw.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");

/** The four definer functions the order lets the seed call (A-101, A-145, A-112; M-04). */
const SEED_FUNCTIONS = ["organization_create", "store_create", "user_add", "user_set_pin"] as const;

/** The comment lines immediately above the line at `index` of the raw file. */
function commentAbove(index: number): string {
  const lines = raw.slice(0, index).split("\n");
  lines.pop(); // the statement's own line, up to the match
  const block: string[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = (lines[i] ?? "").trim();
    if (l.startsWith("--")) block.unshift(l);
    else if (l === "" && block.length === 0) continue;
    else break;
  }
  return block.join("\n");
}

describe("A-101 — the seed reaches the database through definer functions wherever one exists; where it cannot, a comment names what it stands in for", () => {
  it("writes no public table except the fabricated system_administrators row", () => {
    const writes = [...code.matchAll(/\b(insert\s+into|update|delete\s+from|truncate|copy|merge\s+into)\s+([a-z_."]+)/gi)].map(
      (m) => `${(m[1] ?? "").toLowerCase().replace(/\s+/g, " ")} ${(m[2] ?? "").toLowerCase()}`,
    );
    expect(writes).toEqual(["insert into public.system_administrators"]);
  });

  it("A-110 — the one direct insert is preceded by a comment naming A-110", () => {
    const at = raw.search(/^\s*insert\s+into\s+public\.system_administrators/im);
    expect(at).toBeGreaterThan(-1);
    expect(commentAbove(at)).toMatch(/A-110/);
  });

  it("A-115 — the fabricated pepper is preceded by a comment naming A-115", () => {
    const at = raw.search(/^\s*(select|perform)\s+vault\.create_secret/im);
    expect(at).toBeGreaterThan(-1);
    expect(commentAbove(at)).toMatch(/A-115/);
  });

  it("every app. call is one of the four functions the order names, and each is called", () => {
    const called = [...code.matchAll(/\bapp\.([a-z_]+)\s*\(/g)].map((m) => m[1] ?? "");
    expect(called.filter((f) => !(SEED_FUNCTIONS as readonly string[]).includes(f))).toEqual([]);
    for (const f of SEED_FUNCTIONS) expect(called, f).toContain(f);
  });

  it("calls no app_internal helper and no Auth write (A-101's Auth half: auth_user_link is not called)", () => {
    expect(code).not.toMatch(/\bapp_internal\./);
    expect(code).not.toMatch(/auth_user_link/);
    expect(code).not.toMatch(/\bauth\.users\b/);
  });
});

describe("A-101 — the seed runs as a session the functions accept, setting the claims before each block (A-145: sysadmin; E-01 d36: the Owner's personal session)", () => {
  const setRe = /set_config\(\s*'request\.jwt\.claims'\s*,([\s\S]*?);/g;
  const sets = [...code.matchAll(setRe)].map((m) => {
    const args = m[1] ?? "";
    return {
      at: m.index,
      principal: /'principal'\s*,\s*'([a-z]+)'/.exec(args)?.[1] ?? null,
      store: /'store_id'/.test(args),
      cleared: /^\s*''\s*,/.test(args),
    };
  });
  const calls = [...code.matchAll(/\bapp\.([a-z_]+)\s*\(/g)].map((m) => ({ fn: m[1] ?? "", at: m.index }));
  const claimsBefore = (at: number) => [...sets].reverse().find((s) => s.at < at);

  it("sets claims for the sysadmin principal and the personal session, and no other", () => {
    const principals = new Set(sets.filter((s) => !s.cleared).map((s) => s.principal));
    expect([...principals].sort()).toEqual(["person", "sysadmin"]);
  });

  it("organization_create runs under the sysadmin claims (A-145)", () => {
    for (const c of calls.filter((c) => c.fn === "organization_create")) {
      expect(claimsBefore(c.at)?.principal).toBe("sysadmin");
    }
  });

  it("store_create runs on the Owner's personal session with no Store picked (E-01 d36)", () => {
    for (const c of calls.filter((c) => c.fn === "store_create")) {
      const s = claimsBefore(c.at);
      expect(s?.principal).toBe("person");
      expect(s?.store).toBe(false);
    }
  });

  it("user_add and user_set_pin run on the Owner's personal session with the new Store picked (E-01 d43)", () => {
    for (const c of calls.filter((c) => c.fn === "user_add" || c.fn === "user_set_pin")) {
      const s = claimsBefore(c.at);
      expect(s?.principal, c.fn).toBe("person");
      expect(s?.store, c.fn).toBe(true);
    }
  });

  it("the order of blocks: organization_create, then store_create, then user_add, then user_set_pin", () => {
    const first = (fn: string) => calls.find((c) => c.fn === fn)!.at;
    expect(first("organization_create")).toBeLessThan(first("store_create"));
    expect(first("store_create")).toBeLessThan(first("user_add"));
    expect(first("user_add")).toBeLessThan(first("user_set_pin"));
  });

  it("the claims are cleared at the end of the file, after the last call", () => {
    const last = sets.at(-1);
    expect(last?.cleared).toBe(true);
    expect(calls.every((c) => c.at < (last?.at ?? -1))).toBe(true);
  });

  it("A-115 — the pepper is created before any PIN is set", () => {
    const pepper = code.search(/vault\.create_secret/);
    const firstPin = Math.min(...calls.filter((c) => c.fn === "user_add" || c.fn === "user_set_pin").map((c) => c.at));
    expect(pepper).toBeGreaterThan(-1);
    expect(pepper).toBeLessThan(firstPin);
  });

  it("A-101 — the refusal comes first: before the pepper, the fabricated row and any call", () => {
    const refusal = code.search(/if\s+exists\s*\(\s*select\s+1\s+from\s+public\.organizations\s*\)/i);
    expect(refusal).toBeGreaterThan(-1);
    const firstWrite = Math.min(code.search(/vault\.create_secret/), code.search(/insert\s+into/i), ...calls.map((c) => c.at));
    expect(refusal).toBeLessThan(firstWrite);
  });
});

describe("A-109 — production receives the migrations merged to main and is never seeded (A-101)", () => {
  /** Every file under a directory, recursively. */
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });

  /** A command that would apply the seed to a linked or remote project. */
  const PUSHES_SEED = [
    /--include-seed/,
    /db\s+reset\b[^\n|]*--(linked|db-url)/,
    /db\s+seed\b/,
    /(psql|db\s+query)\b[^\n|]*seed\.sql/,
  ];

  const sources: [string, string][] = [];
  for (const f of walk(join(root, ".github"))) sources.push([f, readFileSync(f, "utf8")]);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts?: Record<string, string> };
  sources.push(["package.json scripts", Object.values(pkg.scripts ?? {}).join("\n")]);
  const runbook = join(root, "docs/build/runbook.md");
  if (existsSync(runbook)) sources.push([runbook, readFileSync(runbook, "utf8")]);

  it("the sources it reads exist", () => {
    expect(sources.length).toBeGreaterThan(2);
    expect(existsSync(runbook)).toBe(true);
  });

  it.each(PUSHES_SEED.map((re) => [re.source, re] as const))("nothing runs %s", (_name, re) => {
    expect(sources.filter(([, text]) => re.test(text)).map(([f]) => f)).toEqual([]);
  });

  it("the patterns catch what they are for", () => {
    for (const bad of [
      "supabase db push --include-seed",
      "supabase db reset --linked",
      "supabase db reset --db-url postgres://x",
      "psql $PROD -f supabase/seed.sql",
    ]) {
      expect(PUSHES_SEED.some((re) => re.test(bad)), bad).toBe(true);
    }
    for (const ok of ["supabase db push", "supabase db reset", "supabase test db"]) {
      expect(PUSHES_SEED.some((re) => re.test(ok)), ok).toBe(false);
    }
  });
});
