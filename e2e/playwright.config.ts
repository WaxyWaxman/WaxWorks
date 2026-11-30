// The end-to-end suite (A-85): its own package, its own browser install. One
// directory per flow, one spec per register row (docs/qa/e2e-register.md).
// Specs are QA's (/qa automate); nothing here is written by a work order's
// developer.
//
// A-170: every run signs the seeded principals in through the product first —
// the `setup` project (fixtures/auth.setup.ts), which `chromium` depends on —
// so the target is apps/web at http://localhost:3000 on the local stack, the
// WebAuthn origin. The setup refuses any other PLAYWRIGHT_BASE_URL; the
// prototype can still be driven with `--no-deps`, without signed-in principals.
import { defineConfig, devices, type PlaywrightTestConfig } from "@playwright/test";
import { checkTarget, localStack, ORIGIN } from "./fixtures/stack";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? ORIGIN;

/**
 * apps/web's server, against the local stack: its URL and keys read from
 * `supabase status` at run time, never written to a file (A-100, A-170).
 * The setup's own guard predicate decides (#335 review C4): unless
 * PLAYWRIGHT_BASE_URL is exactly the origin, no stack and no key are read; unless
 * the stack is loopback, there is no server. Either way the setup's guard then
 * refuses and says why.
 */
function webServer(): PlaywrightTestConfig["webServer"] | undefined {
  const target = checkTarget(process.env.PLAYWRIGHT_BASE_URL, localStack);
  if (!target.ok) return undefined;
  const stack = target.stack;
  const web = "pnpm --filter @waxworks/web exec next";
  return {
    // CI serves a production build; locally `next dev`, or a server already on :3000.
    command: process.env.CI ? `${web} build && ${web} start --port 3000` : `${web} dev --port 3000`,
    cwd: "..",
    url: `${ORIGIN}/sign-in`,
    reuseExistingServer: !process.env.CI,
    timeout: 600_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      NEXT_PUBLIC_SUPABASE_URL: stack.url,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
      // A-117's confirmation and A-91's acts read the local stack's development key (A-170).
      SUPABASE_SECRET_KEY: stack.secretKey,
    },
  };
}

const server = webServer();

export default defineConfig({
  ...(server ? { webServer: server } : {}),
  testDir: ".",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    // A-170: the seed's Auth half and the principals' sign-ins, before any spec.
    // No retry (#335 review C1): a second attempt after a mid-enrolment failure
    // is refused by the plan and buries the first error. No trace (A-172,
    // sr-talbot 2026-11-30): a setup trace holds the run's store password and
    // session cookies, and CI uploads failure artifacts. Specs keep theirs.
    {
      name: "setup",
      testMatch: /fixtures\/.*\.setup\.ts$/,
      timeout: 180_000,
      retries: 0,
      use: { ...devices["Desktop Chrome"], trace: "off" },
    },
    {
      name: "chromium",
      testMatch: /[EMOS]-\d{2}\/.*\.spec\.ts$/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
