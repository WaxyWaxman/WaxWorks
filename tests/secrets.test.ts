import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

// Every tracked and untracked-but-not-ignored file, minus the documents (which
// name the variable to say where it must not be) and this test.
const files = () =>
  execSync("git ls-files -z --cached --others --exclude-standard", { cwd: root })
    .toString()
    .split("\0")
    .filter(Boolean)
    .filter((f) => !f.startsWith("docs/") && !f.endsWith(".md") && f !== "tests/secrets.test.ts");

const text = (f: string) => {
  try {
    return readFileSync(join(root, f), "utf8");
  } catch {
    return "";
  }
};

// A-109: the service-role key is Supabase's secret key (`sb_secret_…`), named
// SUPABASE_SECRET_KEY. The legacy SUPABASE_SERVICE_ROLE_* names stay covered.
//
// The one test harness that names the key: E-01-U-M1's integration suite sets it
// from the *local* stack (`supabase status`, A-126) so the server-only module can
// be exercised. It never holds a value of its own — the `sb_secret_` and JWT
// checks below still read it. The exception is that one line, not the file: any
// other assignment or mention of the key in it still fails. E-01-U-M1 findings 1, 44.
//
// The second: A-170's end-to-end web server. `e2e/playwright.config.ts` hands
// apps/web the *local* stack's key, read from `supabase status` at run time behind
// A-170's loopback guard, because A-117's passkey confirmation (a real Server
// Action) reads it. Again that one line, not the file. Admitted by sr-talbot,
// 2026-11-30, with A-170's setup.
//
// Each exception is a WHOLE line (trimmed), and must occur exactly once (#335
// review C2): only a line equal to it is removed, so the same text inside a
// longer line (`FOO_SUPABASE_SECRET_KEY: stack.secretKey,`) still fails, and a
// second copy fails the test below.
const localHarnessLines: Record<string, string> = {
  "apps/web/integration/e01.integration.test.ts": "process.env.SUPABASE_SECRET_KEY = s.secretKey;",
  "e2e/playwright.config.ts": "SUPABASE_SECRET_KEY: stack.secretKey,",
};
const lines = (f: string) => text(f).split(/\r?\n/);
const scrubbed = (f: string) => {
  const line = localHarnessLines[f];
  return line === undefined ? text(f) : lines(f).filter((l) => l.trim() !== line).join("\n");
};

describe("A-91, A-100, A-109 — the service-role key is a server-runtime variable set in the platform and present in no file", () => {
  it(".env.example names SUPABASE_SECRET_KEY with no value (A-109)", () => {
    expect(text(".env.example")).toMatch(/^SUPABASE_SECRET_KEY=\s*$/m);
  });

  it.each(Object.entries(localHarnessLines))("the exception in %s is one whole line, exactly once (#335 review C2)", (f, line) => {
    expect(lines(f).filter((l) => l.trim() === line)).toHaveLength(1);
  });

  it("no file assigns a value to a service-role variable", () => {
    const assigned = /SUPABASE_(SERVICE_ROLE|SECRET)[A-Z_]*[ \t]*[=:][ \t]*["']?[A-Za-z0-9._-]{8,}/;
    expect(files().filter((f) => assigned.test(scrubbed(f)))).toEqual([]);
  });

  it("no file holds a Supabase secret key (A-109)", () => {
    const secret = /sb_secret_[A-Za-z0-9_-]{8,}/;
    expect(files().filter((f) => secret.test(text(f)))).toEqual([]);
  });

  // A-91 as amended by A-117, conventions §2.1: the key's readers are the Server
  // Actions behind A-91's Auth acts and A-117's passkey confirmation, and they
  // reach it through one server-only module. A second reader is a new door:
  // add it here only with the A-n that admits it.
  it("A-91, A-117 — the service-role key is named in one server-only module and in no other source file", () => {
    const named = /SUPABASE_(SERVICE_ROLE|SECRET)[A-Z_]*/;
    const allowed = [".env.example", "apps/web/lib/supabase/service.ts", "apps/web/structure.test.ts"];
    expect(files().filter((f) => named.test(scrubbed(f)) && !allowed.includes(f))).toEqual([]);
    expect(text("apps/web/lib/supabase/service.ts")).toMatch(/^import ["']server-only["'];?\s*$/m);
  });

  it("no NEXT_PUBLIC_ name carries SERVICE or SECRET", () => {
    const leak = /NEXT_PUBLIC_[A-Z0-9_]*(SERVICE|SECRET)/;
    expect(files().filter((f) => leak.test(text(f)))).toEqual([]);
  });

  it("no file holds a Supabase JWT that names the service_role", () => {
    // A service-role JWT decodes to {"role":"service_role"}; its second segment always starts like this.
    const jwt = /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS[A-Za-z0-9_-]*/;
    expect(files().filter((f) => jwt.test(text(f)))).toEqual([]);
  });
});
