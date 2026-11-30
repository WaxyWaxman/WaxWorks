// M1 seed (D) — the seed file read as text (docs/build/orders/M1-seed.md rows 1, 5, 11, 12, 15, 17).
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

  it("A-101, A-165 — the refusal comes first: before the pepper, the fabricated row and any call", () => {
    const refusal = refusalBlock(code);
    expect(refusal).not.toBeNull();
    expect(refusal?.condition).toMatch(/public\.organizations/);
    expect(refusal?.at ?? Infinity).toBeLessThan(firstWrite(code));
  });

  it("A-101, A-165 — the refusal shares one statement with every write, so no client can run past it", () => {
    const blocks = [...code.matchAll(/\bdo\s+\$\$([\s\S]*?)\$\$\s*;/g)];
    expect(blocks).toHaveLength(1);
    const block = blocks[0]!;
    const body = block[1] ?? "";
    expect(code.slice(0, block.index).trim(), "nothing before the do block").toBe("");
    expect(code.slice(block.index + block[0].length).trim(), "only the claims clear after it").toMatch(
      /^select\s+set_config\(\s*'request\.jwt\.claims'\s*,\s*''\s*,\s*false\s*\)\s*;$/i,
    );
    expect(body).toMatch(/raise\s+exception\s+'seed_refused:/i);
    expect(body).toMatch(/vault\.create_secret/);
    expect(body).toMatch(/insert\s+into\s+public\.system_administrators/i);
    expect([...body.matchAll(/\bapp\.[a-z_]+\s*\(/g)]).toHaveLength(calls.length);
  });
});

/** The text between the parentheses of the call whose `(` is at `open`. */
function parenArgs(text: string, open: number): string {
  let depth = 0;
  let inStr = false;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'") inStr = !inStr;
    if (inStr) continue;
    if (ch === "(") depth++;
    if (ch === ")" && --depth === 0) return text.slice(open + 1, i);
  }
  throw new Error(`unbalanced parentheses from ${open}`);
}

/**
 * The refusal's `if <condition> then <body> end if;`, and where it starts — anchored on
 * its `seed_refused` raise: the last `if` before that raise, so an `if` added above it
 * does not take its place.
 */
function refusalBlock(src: string): { at: number; condition: string; body: string } | null {
  const raiseAt = src.search(/raise\s+exception\s+'seed_refused:/i);
  if (raiseAt < 0) return null;
  const at = [...src.slice(0, raiseAt).matchAll(/\bif\b/gi)].at(-1)?.index;
  if (at === undefined) return null;
  const m = /^if\b([\s\S]*?)\bthen\b([\s\S]*?)\bend\s+if\s*;/i.exec(src.slice(at));
  return m ? { at, condition: m[1] ?? "", body: m[2] ?? "" } : null;
}

/** Where the first write in `src` starts: the pepper, the insert, or an `app.` call. */
function firstWrite(src: string): number {
  const at = [src.search(/vault\.create_secret/), src.search(/insert\s+into/i), ...[...src.matchAll(/\bapp\.[a-z_]+\s*\(/g)].map((m) => m.index)];
  return Math.min(...at.filter((i) => i >= 0));
}

/** A `jsonb_build_object(k, v, …)` argument list as key → string literal, or `<expr>` for anything else. */
function buildObjectPairs(args: string): Record<string, string> {
  const parts: string[] = [];
  let depth = 0;
  let inStr = false;
  let cur = "";
  for (const ch of args) {
    if (ch === "'") inStr = !inStr;
    if (!inStr) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  parts.push(cur.trim());
  const out: Record<string, string> = {};
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const key = (parts[i] ?? "").replace(/^'|'$/g, "");
    const val = parts[i + 1] ?? "";
    out[key] = /^'[^']*'$/.test(val) ? val.slice(1, -1) : "<expr>";
  }
  return out;
}

describe("A-165 — the seed refuses, before writing anything, a database that already holds an Organization, a System Administrator or a pin_pepper secret; the pepper is created unconditionally", () => {
  const refusal = refusalBlock(code);
  const condition = refusal?.condition ?? "";

  it("the refusal is found by its seed_refused raise, not by being the first if in the file", () => {
    const decoy = code.replace(/\bbegin\b/, "begin\n  if true then null; end if;");
    expect(decoy).not.toBe(code);
    expect(refusalBlock(decoy)?.condition).toMatch(/public\.organizations/);
  });

  it("the refusal is one condition reading organizations, system_administrators and the pin_pepper secret, and raises", () => {
    expect(condition).toMatch(/exists\s*\(\s*select\s+1\s+from\s+public\.organizations\s*\)/i);
    expect(condition).toMatch(/exists\s*\(\s*select\s+1\s+from\s+public\.system_administrators\s*\)/i);
    expect(condition).toMatch(/exists\s*\(\s*select\s+1\s+from\s+vault\.secrets\s+where\s+name\s*=\s*'pin_pepper'\s*\)/i);
    expect(refusal?.body ?? "").toMatch(/raise\s+exception\s+'seed_refused:/i);
  });

  it("create_secret carries no where not exists — the pepper is created unconditionally", () => {
    const stmt = /vault\.create_secret[\s\S]*?;/.exec(code)?.[0] ?? "";
    expect(stmt).not.toBe("");
    expect(stmt).not.toMatch(/where\s+not\s+exists/i);
  });

  it("the header's rule 4 says A-165", () => {
    const rule4 = /^--\s+4\.\s+Refusal\b[\s\S]*?(?=^--\s*$)/m.exec(raw)?.[0] ?? "";
    expect(rule4).not.toBe("");
    expect(rule4).toMatch(/A-165/);
  });
});

describe("A-170 (3), A-110 as amended — the seed opens a 24-hour enrolment window on the fabricated System Administrator row (docs/build/orders/M1-e2e-sign-in.md row 1)", () => {
  const insertAt = code.search(/insert\s+into\s+public\.system_administrators/i);
  const insert = insertAt < 0 ? "" : (/insert\s+into\s+public\.system_administrators[\s\S]*?;/i.exec(code.slice(insertAt))?.[0] ?? "");
  const columns = /system_administrators\s*\(([^)]*)\)/i.exec(insert)?.[1]?.split(",").map((c) => c.trim()) ?? [];
  const values = (() => {
    const v = insert.search(/\bvalues\s*\(/i);
    return v < 0 ? [] : splitTopLevel(parenArgs(insert, insert.indexOf("(", v)));
  })();

  it("the fabricated row's enrolment_open_until is now() + interval '24 hours'", () => {
    const i = columns.indexOf("enrolment_open_until");
    expect(i, `columns: ${columns.join(", ")}`).toBeGreaterThan(-1);
    expect((values[i] ?? "").replace(/\s+/g, " ")).toMatch(/^now\(\) \+ interval '24 hours'$/i);
  });

  it("the window is written inside the one do block, after A-165's refusal — by the insert, so the seed still writes no other public table (M1-seed rows 11, 15)", () => {
    const block = /\bdo\s+\$\$([\s\S]*?)\$\$\s*;/.exec(code);
    expect(block).not.toBeNull();
    const start = block!.index;
    const end = start + block![0].length;
    const at = code.search(/enrolment_open_until/);
    expect(at).toBeGreaterThan(start);
    expect(at).toBeLessThan(end);
    expect(at).toBeGreaterThan(refusalBlock(code)?.at ?? Infinity);
    expect([...code.matchAll(/enrolment_open_until/g)]).toHaveLength(1);
  });

  it("a comment naming A-170 precedes the write", () => {
    const at = raw.search(/^\s*insert\s+into\s+public\.system_administrators/im);
    expect(at).toBeGreaterThan(-1);
    expect(commentAbove(at)).toMatch(/A-170/);
  });
});

/** A comma-separated list split at depth 0, outside string literals. */
function splitTopLevel(args: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inStr = false;
  let cur = "";
  for (const ch of args) {
    if (ch === "'") inStr = !inStr;
    if (!inStr) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  parts.push(cur.trim());
  return parts;
}

describe("A-101, A-87 — the claims the seed sets are the hook's, and where they differ the file says why", () => {
  it("a comment naming the missing `sub` precedes every personal-session claims block (the seeded Owner has no Auth user)", () => {
    const personal = [...raw.matchAll(/^[ \t]*perform\s+set_config\(\s*'request\.jwt\.claims'\s*,([\s\S]*?);/gm)].filter((m) =>
      /'principal'\s*,\s*'person'/.test(m[1] ?? ""),
    );
    expect(personal.length).toBeGreaterThan(0);
    for (const m of personal) expect(commentAbove(m.index), raw.slice(m.index, m.index + 80)).toMatch(/`sub`/);
  });

  it("block 1's sysadmin claims are the literal 0060_seed.test.sql feeds the hook against (same keys, same literal values)", () => {
    const block1 = [...code.matchAll(/set_config\(\s*'request\.jwt\.claims'\s*,/g)]
      .map((m) => code.indexOf("jsonb_build_object(", m.index))
      .map((open) => buildObjectPairs(parenArgs(code, open + "jsonb_build_object".length)))
      .find((p) => p.principal === "sysadmin");
    const pgtap = readFileSync(join(root, "supabase/tests/0060_seed.test.sql"), "utf8");
    const def = pgtap.search(/create function pg_temp\.seed_block1_claims\(\)/);
    expect(def).toBeGreaterThan(-1);
    const open = pgtap.indexOf("jsonb_build_object(", def);
    const expected = buildObjectPairs(parenArgs(pgtap, open + "jsonb_build_object".length));
    expect(block1).toBeDefined();
    expect(block1).toEqual(expected);
    for (const k of ["org_id", "store_id", "user_id"]) expect(Object.keys(block1 ?? {})).not.toContain(k);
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
