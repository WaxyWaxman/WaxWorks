import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("A-85 — the end-to-end suite is a top-level e2e/ directory, outside both apps", () => {
  it("e2e/ is its own package and a workspace member, with @playwright/test", () => {
    const pkg = JSON.parse(read("e2e/package.json"));
    expect(pkg.name).toBe("@waxworks/e2e");
    expect(pkg.devDependencies["@playwright/test"]).toBeTruthy();
    expect(read("pnpm-workspace.yaml")).toMatch(/^\s*-\s*e2e\s*$/m);
  });

  it("its config drives PLAYWRIGHT_BASE_URL and matches one spec per register row under a flow directory", () => {
    const cfg = read("e2e/playwright.config.ts");
    expect(cfg).toMatch(/process\.env\.PLAYWRIGHT_BASE_URL/);
    expect(cfg).toMatch(/testMatch:\s*\/\[EMOS\]-/); // one spec per register row, under a flow directory
    expect(existsSync(join(root, "e2e/fixtures"))).toBe(true);
  });

  // From /qa automate's first rows (2026-11-30) specs exist; each is one register
  // row, under its flow's directory, named for the row (A-85).
  it("it lives outside both apps, and every spec is one register row under its flow — specs are QA's (/qa automate)", () => {
    expect(existsSync(join(root, "apps/web/e2e"))).toBe(false);
    expect(existsSync(join(root, "apps/web/playwright.config.ts"))).toBe(false);
    const specs = execSync("git ls-files -z --cached --others --exclude-standard -- e2e", { cwd: root })
      .toString()
      .split("\0")
      .filter((f) => /\.spec\.ts$/.test(f));
    const register = read("docs/qa/e2e-register.md");
    for (const f of specs) {
      const m = /^e2e\/([EMOS]-\d{2})\/(\1-T\d+)\.spec\.ts$/.exec(f);
      expect(m, `${f} is e2e/<FLOW>/<FLOW>-T<n>.spec.ts`).not.toBeNull();
      expect(register, `${f}'s row ${m![2]} is in the register`).toMatch(new RegExp(`^\\| ${m![2]} \\|`, "m"));
    }
  });

  it("the root test script excludes e2e; the suite runs as CI's seventh job (A-97, A-170)", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.scripts.test).toMatch(/--filter\s+!@waxworks\/e2e/);
    // Statements only. A-97 kept Playwright out of the six jobs until the suite
    // had something to hold; A-170's sign-in setup is that point, in its own job 7.
    const ci = read(".github/workflows/build-check.yml")
      .split("\n")
      .filter((x) => !x.trim().startsWith("#"))
      .join("\n");
    expect(ci).toMatch(/name:\s*["']?7 e2e/);
    expect(ci).toMatch(/@waxworks\/e2e/);
  });
});
