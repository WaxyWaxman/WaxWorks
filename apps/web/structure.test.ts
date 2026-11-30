// Rules about where code sits and what it may reach, read from the source tree.
import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = __dirname;
const contractsSrc = resolve(root, "../../packages/contracts/src");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const rel = (p: string) => relative(root, p).replace(/\\/g, "/");
const isTest = (p: string) => /\.test\.tsx?$/.test(p) || rel(p).startsWith("test-support/") || rel(p).startsWith("integration/");
const all = walk(root);
const source = all.filter((p) => !isTest(p) && !/vitest\.(config|setup)/.test(p));
const text = new Map(all.map((p) => [p, readFileSync(p, "utf8")]));
const directive = (p: string) => (text.get(p) ?? "").match(/^\s*(?:\/\/[^\n]*\n\s*)*["'](use client|use server)["']/)?.[1] ?? null;

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

function imports(p: string): string[] {
  const src = text.get(p) ?? readFileSync(p, "utf8");
  const specs = [...src.matchAll(/(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1] ?? m[2]!);
  return specs.map((s) => resolveImport(p, s)).filter((x): x is string => x !== null);
}

const SERVICE = join(root, "lib", "supabase", "service.ts");

describe("A-91 — the service-role key is read only in a server-side handler and exists nowhere else", () => {
  it("A-91 — no client component reaches the service-role module through its imports", () => {
    const clients = source.filter((p) => directive(p) === "use client");
    expect(clients.length).toBeGreaterThan(5);
    for (const start of clients) {
      const seen = new Set<string>();
      const queue = [start];
      while (queue.length) {
        const p = queue.pop()!;
        if (seen.has(p)) continue;
        seen.add(p);
        // A "use server" module reaches the browser as a reference, never as code.
        if (p !== start && directive(p) === "use server") continue;
        expect(p, `${rel(start)} reaches ${rel(SERVICE)}`).not.toBe(SERVICE);
        queue.push(...imports(p));
      }
    }
  });

  // M-04-U-M1 row 24: the Auth acts' Server Actions reach the module through one
  // server-only composition root, app/(auth)/actions/deps.ts, which only
  // "use server" files import.
  const ACTION_DEPS = join(root, "app", "(auth)", "actions", "deps.ts");

  it("A-91 — only Server Actions import the service-role module, directly or through the actions' server-only root", () => {
    const importers = source.filter((p) => imports(p).includes(SERVICE));
    expect(importers.map(rel).sort()).toEqual(["app/(auth)/actions/deps.ts", "app/(auth)/auth/confirm/actions.ts"]);
    for (const p of importers.filter((x) => x !== ACTION_DEPS)) expect(directive(p)).toBe("use server");
    expect((text.get(ACTION_DEPS) ?? "").match(/^\s*import\s+["'][^"']+["'];/m)?.[0].trim()).toBe('import "server-only";');
    const depsImporters = source.filter((p) => imports(p).includes(ACTION_DEPS)).map(rel).sort();
    expect(depsImporters).toEqual(["app/(auth)/actions/organizations.ts", "app/(auth)/actions/people.ts", "app/(auth)/actions/stores.ts"]);
    for (const p of depsImporters) expect(directive(join(root, p)), p).toBe("use server");
  });

  it("A-91 — every Auth admin call is the service module's: no other source file names supabase-js's admin API (M-04-U-M1 row 24)", () => {
    const admin = source.filter((p) => /auth\.admin\b|\badmin\(\)\./.test(text.get(p) ?? "")).map(rel);
    expect(admin).toEqual(["lib/supabase/service.ts"]);
  });

  it("A-91 — SUPABASE_SECRET_KEY is read in one file, and never under a NEXT_PUBLIC_ name", () => {
    const readers = source.filter((p) => (text.get(p) ?? "").includes("SUPABASE_SECRET_KEY"));
    expect(readers.map(rel)).toEqual(["lib/supabase/service.ts"]);
    for (const p of source) expect(text.get(p) ?? "").not.toMatch(/NEXT_PUBLIC_[A-Z_]*(SECRET|SERVICE)/);
  });

  it("A-91 — the service-role module's first import is server-only, so Next refuses it in any client bundle", () => {
    const first = (text.get(SERVICE) ?? "").match(/^\s*import\s[^;]*;|^\s*import\s+["'][^"']+["'];/m)?.[0] ?? "";
    expect(first.trim()).toBe('import "server-only";');
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
    expect(pkg.dependencies?.["server-only"]).toBeDefined();
  });
});

describe("A-4 — a screen never calls supabase-js insert/update/delete; every write goes through a contracts wrapper (conventions §4)", () => {
  it("A-4 — no table write anywhere in apps/web", () => {
    for (const p of source) {
      const src = text.get(p) ?? "";
      expect(src, rel(p)).not.toMatch(/\.from\(\s*["'`][^"'`]+["'`]\s*\)[\s\S]{0,40}?\.(insert|update|upsert|delete)\s*\(/);
    }
  });

  it("A-4 — no screen calls rpc itself: database functions are reached through the typed wrappers", () => {
    for (const p of source) {
      if (rel(p) === "app/providers.tsx") continue; // the composition root forwards WaxClient.rpc to the real client
      expect(text.get(p) ?? "", rel(p)).not.toMatch(/(supabase|\.schema\([^)]*\))\s*\.rpc\(/);
      expect(text.get(p) ?? "", rel(p)).not.toMatch(/\bwax\.rpc\(/);
    }
  });
});

describe("A-98 — the fake is chosen by an explicit client at the composition root, never by an environment variable read inside a wrapper", () => {
  it("A-98 — no process.env in the contracts' wrappers", () => {
    for (const p of walk(contractsSrc)) expect(readFileSync(p, "utf8"), p).not.toMatch(/process\.env/);
  });

  it("A-98 — in apps/web, process.env is read only at the composition root and the platform's own config", () => {
    const readers = source.filter((p) => /process\.env/.test(text.get(p) ?? "")).map(rel).sort();
    const allowed = ["instrumentation-client.ts", "instrumentation.ts", "lib/supabase/env.ts", "lib/supabase/service.ts", "sentry.edge.config.ts", "sentry.server.config.ts"];
    for (const r of readers) expect(allowed, r).toContain(r);
  });

  it("A-98 — the WaxClient is built once at the root; the fake is imported by tests only", () => {
    const realBuilders = source.filter((p) => /createSupabaseWaxClient\(/.test(text.get(p) ?? "")).map(rel).sort();
    // The browser's root, the service role's, and the request-scoped client a
    // Server Action calls the definer function with (A-91, M-04-U-M1).
    expect(realBuilders).toEqual(["app/providers.tsx", "lib/supabase/server.ts", "lib/supabase/service.ts"]);
    const fakeImport = /from\s+["']@waxworks\/contracts\/fake["']/;
    for (const p of source) expect(text.get(p) ?? "", rel(p)).not.toMatch(fakeImport);
    const tests = all.filter(isTest).filter((p) => fakeImport.test(text.get(p) ?? ""));
    expect(tests.length).toBeGreaterThan(0);
  });
});

describe("A-9 — styling is Tailwind and shadcn/ui (conventions §4): a button is components/ui/button.tsx", () => {
  it("A-9 — no screen renders a raw <button>; components/ui is where the primitive lives", () => {
    const raw = source.filter((p) => !rel(p).startsWith("components/ui/") && /<button[\s>]/.test(text.get(p) ?? "")).map(rel);
    expect(raw).toEqual([]);
  });
});

describe("A-2 — till screens are client components; back-office screens are server-rendered", () => {
  it.each([
    "components/identify/identification-prompt.tsx",
    "components/pin/pin-pad.tsx",
    "components/pin/manager-line.tsx",
    "components/shell/store-shell.tsx",
    "components/shell/app-shell.tsx",
    "app/(till)/layout.tsx",
  ])("A-2 — %s carries \"use client\"", (f) => {
    expect(directive(join(root, f))).toBe("use client");
  });

  it("A-2 — the back-office layout is not a client component", () => {
    expect(directive(join(root, "app/(back)/layout.tsx"))).toBeNull();
  });

  it("A-2 — sign-in and accept pages and the Auth Server Action sit under app/(auth) (conventions §2)", () => {
    for (const f of ["app/(auth)/sign-in/page.tsx", "app/(auth)/sign-in/personal/page.tsx", "app/(auth)/auth/confirm/page.tsx", "app/(auth)/auth/confirm/actions.ts"]) {
      expect(existsSync(join(root, f)), f).toBe(true);
    }
    expect(directive(join(root, "app/(auth)/auth/confirm/actions.ts"))).toBe("use server");
  });
});

describe("A-2 with conventions §4 and §7 — the Users area, Create Store and Create Organization sit in the route group that renders them (M-04-U-M1 row 37)", () => {
  it.each([
    "app/(back)/users/page.tsx",
    "app/(back)/users/layout.tsx",
    "app/(org)/stores/page.tsx",
    "app/(org)/stores/new/page.tsx",
    "app/(org)/stores/layout.tsx",
    "app/(admin)/admin/page.tsx",
    "app/(admin)/admin/organizations/new/page.tsx",
    "app/(admin)/layout.tsx",
  ])("A-2 — %s is a server-rendered route of its group, not a client component", (f) => {
    expect(existsSync(join(root, f)), f).toBe(true);
    expect(directive(join(root, f)), f).toBeNull();
  });

  it("A-2 — the screens they mount are client components, and the Auth acts are Server Actions under app/(auth)", () => {
    for (const f of ["components/users/users-area.tsx", "components/org/create-store.tsx", "components/org/stores-list.tsx", "components/admin/create-organization.tsx", "components/admin/admin-shell.tsx"]) {
      expect(directive(join(root, f)), f).toBe("use client");
    }
    for (const f of ["app/(auth)/actions/people.ts", "app/(auth)/actions/stores.ts", "app/(auth)/actions/organizations.ts"]) {
      expect(directive(join(root, f)), f).toBe("use server");
    }
  });
});

describe("A-98 — every screen takes its WaxClient and Auth port from the composition root (M-04-U-M1 row 38)", () => {
  it("A-98 — the new screens import no Supabase module and read no process.env", () => {
    const screens = source.filter((p) => /^components\/(users|org|admin|refusals)\//.test(rel(p)));
    expect(screens.length).toBeGreaterThan(4);
    for (const p of screens) {
      const src = text.get(p) ?? "";
      expect(src, rel(p)).not.toMatch(/process\.env/);
      expect(src, rel(p)).not.toMatch(/from\s+["'](@supabase\/|@\/lib\/supabase\/)/);
    }
  });
});
