// A-170's guard and A-171's one write, checked with no stack running (#335 review C7).
// The guard's predicate is pure, so its refusals are asserted here. A source scan
// asserts that e2e/ reaches the database only through e2e/fixtures/stack.ts, and
// that the only DML in it is A-171's one update.
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkTarget, guard, isLoopback, ORIGIN, type LocalStack } from "../e2e/fixtures/stack";

const root = join(__dirname, "..");
const local = (url: string, mailUrl: string | null = null) => (): LocalStack => ({ url, publishableKey: "pk", secretKey: "sk", mailUrl });
const never = (): LocalStack => {
  throw new Error("the guard read the stack (and its key) before checking PLAYWRIGHT_BASE_URL");
};

describe("A-170 — the guard: the target is the local stack and http://localhost:3000, or nothing runs", () => {
  it.each(["http://127.0.0.1:54321", "http://127.0.0.1:55321", "http://localhost:3000", "http://[::1]:54321", "http://127.8.9.10:1"])(
    "%s is loopback",
    (url) => expect(isLoopback(url)).toBe(true),
  );

  it.each(["https://abcdefghijkl.supabase.co", "http://10.0.0.1:54321", "http://localhost.example.com", "http://127.0.0.1.nip.io", "http://0.0.0.0:54321", "not a url", ""])(
    "%s is not loopback",
    (url) => expect(isLoopback(url)).toBe(false),
  );

  it.each([undefined, "http://127.0.0.1:3000", "http://localhost:3000/", "https://localhost:3000", "http://localhost:5273", "https://waxworks.example"])(
    "PLAYWRIGHT_BASE_URL=%s is refused before the stack (or its key) is read",
    (base) => {
      const r = checkTarget(base, never);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(/PLAYWRIGHT_BASE_URL must be exactly http:\/\/localhost:3000/);
    },
  );

  it("an API URL that is not loopback is refused", () => {
    const r = checkTarget(ORIGIN, local("https://abcdefghijkl.supabase.co"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/not loopback/);
  });

  it("no running stack is refused, with the reason", () => {
    const r = checkTarget(ORIGIN, () => {
      throw new Error("supabase status failed");
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/supabase status failed/);
  });

  it("the exact origin and a loopback stack pass", () => {
    const r = checkTarget(ORIGIN, local("http://127.0.0.1:54321"));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.stack.url).toBe("http://127.0.0.1:54321");
  });

  // A-170, A-173 (3): the mail container is read by URL (e2e/fixtures/mail.ts), so
  // the URL `supabase status` names for it is held to the API URL's rule.
  it.each(["https://mail.example.com", "http://10.0.0.1:54324", "http://localhost.example.com:54324"])(
    "a mail URL that is not loopback (%s) is refused, though the API URL is",
    (mail) => {
      const r = checkTarget(ORIGIN, local("http://127.0.0.1:54321", mail));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(/mail URL that is not loopback/);
    },
  );

  it("a loopback mail URL passes, and reaches the guarded stack", () => {
    const r = checkTarget(ORIGIN, local("http://127.0.0.1:54321", "http://127.0.0.1:54324"));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.stack.mailUrl).toBe("http://127.0.0.1:54324");
  });

  it("a stack with no mail container passes the guard; the mail reader refuses it when used", () => {
    const r = checkTarget(ORIGIN, local("http://127.0.0.1:54321", null));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.stack.mailUrl).toBeNull();
  });

  describe("guard() itself", () => {
    const saved = process.env.PLAYWRIGHT_BASE_URL;
    afterEach(() => {
      if (saved === undefined) delete process.env.PLAYWRIGHT_BASE_URL;
      else process.env.PLAYWRIGHT_BASE_URL = saved;
    });
    it("throws REFUSED for a wrong PLAYWRIGHT_BASE_URL, before running the CLI", () => {
      process.env.PLAYWRIGHT_BASE_URL = "http://127.0.0.1:3000";
      expect(() => guard()).toThrow(/e2e setup REFUSED \(A-170\)/);
    });
  });
});

describe("#335 review C1, A-172 — the setup project neither retries nor traces; specs keep their traces", () => {
  const cfg = readFileSync(join(root, "e2e/playwright.config.ts"), "utf8");
  const setupProject = /\{\s*name: "setup",[\s\S]*?\n\s*\},/.exec(cfg)?.[0] ?? "";

  it("the setup project is found", () => expect(setupProject).toMatch(/fixtures\\\/\.\*\\\.setup\\\.ts/));
  it("retries: 0 on the setup project", () => expect(setupProject).toMatch(/\bretries: 0,/));
  it('trace: "off" on the setup project', () => expect(setupProject).toMatch(/\btrace: "off"/));
  it("specs keep retain-on-failure", () => expect(cfg).toMatch(/use: \{\s*baseURL,\s*trace: "retain-on-failure",\s*\}/));
  it("the config's web server uses the setup's guard predicate (C4)", () => {
    expect(cfg).toMatch(/checkTarget\(process\.env\.PLAYWRIGHT_BASE_URL, localStack\)/);
    expect(cfg).not.toMatch(/isLoopback/);
  });
});

describe("A-171 — e2e/ makes one table write, A-171's, and reaches the database only through fixtures/stack.ts", () => {
  const sources = execSync("git ls-files -z --cached --others --exclude-standard -- e2e", { cwd: root })
    .toString()
    .split("\0")
    .filter((f) => /\.(ts|mts|cts|js|mjs)$/.test(f));
  const code = (f: string) => readFileSync(join(root, f), "utf8");
  const DML = /\b(insert\s+into|update\s+[\w."]+\s+set|delete\s+from|truncate\s|merge\s+into|alter\s+table|drop\s+table|create\s+table|copy\s+[\w."]+\s+from)\b/gi;

  it("the scan sees the setup's sources", () => {
    expect(sources).toEqual(expect.arrayContaining(["e2e/fixtures/stack.ts", "e2e/fixtures/auth.setup.ts", "e2e/fixtures/auth-admin.ts"]));
  });

  it("the only DML in e2e/ is stack.ts's one update of system_administrators.enrolment_open_until", () => {
    const found = sources.flatMap((f) => [...code(f).matchAll(DML)].map((m) => `${f}: ${m[0]}`));
    expect(found).toEqual(["e2e/fixtures/stack.ts: update public.system_administrators set"]);
    expect(code("e2e/fixtures/stack.ts")).toMatch(/update public\.system_administrators set enrolment_open_until = now\(\) \+ interval '\$\{SYSADMIN_WINDOW\}' where auth_user_id = '\$\{SYSADMIN_AUTH_USER_ID\}'/);
  });

  it("only stack.ts runs the CLI (db query) and only it issues a write query", () => {
    const cli = sources.filter((f) => /child_process|["']db["']\s*,\s*["']query["']|db query --local/.test(code(f).replace(/\/\/.*$/gm, "")));
    expect(cli).toEqual(["e2e/fixtures/stack.ts"]);
    expect([...code("e2e/fixtures/stack.ts").matchAll(/,\s*"write"\)/g)]).toHaveLength(1);
  });

  // A-170: the setup never resets the stack. Every CLI call in stack.ts is
  // `status` or `db query --local` — no `db reset`, `stop`, `start` (#335 re-check N1).
  it("stack.ts calls the CLI only for status and db query --local — it never resets (A-170)", () => {
    const calls = [...code("e2e/fixtures/stack.ts").matchAll(/supabase\(\s*\[([^\]]*)\]/g)].map((m) => m[1]!.replace(/\s+/g, " ").trim());
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c).toMatch(/^("status"|"db", "query", "--local")/);
    expect(code("e2e/fixtures/stack.ts")).not.toMatch(/["'](reset|stop|start|push|link)["']/);
  });

  // A-170: the mail reader GETs the local mail container and nothing else — no
  // DELETE, no POST: the stack is shared, so a message is matched, never cleared.
  it("the mail reader reads the URL the guard passed, with GET only", () => {
    const mail = code("e2e/fixtures/mail.ts");
    expect(mail).toMatch(/stack\.mailUrl/);
    expect(mail).not.toMatch(/process\.env/);
    expect(mail).not.toMatch(/method:\s*["'](DELETE|POST|PUT|PATCH)["']/i);
    expect([...mail.matchAll(/fetch\(/g)]).toHaveLength(1);
    expect(mail).toMatch(/fetch\(`\$\{base\}\$\{path\}`, \{ method: "GET" \}\)/);
    const fetchers = sources.filter((f) => /\bfetch\(/.test(code(f)));
    expect(fetchers.sort()).toEqual(["e2e/fixtures/auth-admin.ts", "e2e/fixtures/mail.ts", "e2e/fixtures/records.ts"]);
  });

  it("PostgREST is reached by auth-admin.ts for rpc/auth_user_link, and by records.ts's reads (A-173 (1))", () => {
    const rest = sources.flatMap((f) => [...code(f).matchAll(/\/rest\/v1\/[\w/]*/g)].map((m) => `${f}: ${m[0]}`));
    expect(rest.sort()).toEqual(["e2e/fixtures/auth-admin.ts: /rest/v1/rpc/auth_user_link", "e2e/fixtures/records.ts: /rest/v1/"]);
  });

  // A-173 (1): a record is read as the acting principal — GET only, the session's
  // own token and the publishable key, over a fixed list of tables. Never the
  // secret key, never an rpc, never a write.
  it("records.ts GETs a listed table with the session's token and the publishable key, and nothing else", () => {
    const rec = code("e2e/fixtures/records.ts");
    expect([...rec.matchAll(/fetch\(/g)]).toHaveLength(1);
    expect(rec).toMatch(/fetch\(`\$\{stack\.url\}\/rest\/v1\/\$\{table\}\?\$\{query\}`, \{\s*method: "GET",/);
    expect(rec).not.toMatch(/method:\s*["'](DELETE|POST|PUT|PATCH)["']/i);
    expect(rec).not.toMatch(/secretKey|rpc\//);
    expect(rec).toMatch(/apikey: stack\.publishableKey, authorization: `Bearer \$\{token\}`/);
    expect(rec).toMatch(/if \(!\(RECORD_TABLES as readonly string\[\]\)\.includes\(table\)\) throw/);
  });
});
