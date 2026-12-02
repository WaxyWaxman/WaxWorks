// A-173 (3)'s worker-scoped Organization. Each Playwright worker makes one
// through the product (fixtures/organization.ts): an Organization, its Owner
// signed in with a passkey, and Store A, which is the Owner's pick. A spec that
// consumes state takes `test` from here instead of @playwright/test:
//
//   import { expect, test } from "../fixtures/worker-org";
//   test("...", async ({ workerOrg, ownerPage }) => { ... });
//
// The Organization belongs to the worker, and the tests in one worker run one
// after another. A test may change it: create a Store, move the Owner's pick,
// add people. So a test asserts against what it made, never against a count,
// and a test that needs a pick or a Store sets it first. No seeded principal is
// touched.
//
// The Owner's session is saved to e2e/.auth/ (git-ignored, A-170) for the life of
// the worker, and deleted at teardown.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { test as base, type Page } from "@playwright/test";
import { runTag } from "./invite";
import { createOrganization, createStore, type MadeOrganization, type MadeStore } from "./organization";
import { AUTH_DIR } from "./principals";
import { guard, ORIGIN } from "./stack";

export interface WorkerOrg extends MadeOrganization {
  /** Store A, created by the Owner when the worker started: their first pick. */
  storeA: MadeStore;
  /** The Owner's saved personal session (storage state). */
  ownerState: string;
}

export const test = base.extend<{ ownerPage: Page }, { workerOrg: WorkerOrg }>({
  workerOrg: [
    async ({ browser }, use, workerInfo) => {
      const stack = guard();
      const tag = runTag();
      const { org, accepted } = await createOrganization(browser, stack, tag);
      const ownerState = join(AUTH_DIR, `worker-org-${workerInfo.workerIndex}-${tag}.state.json`);
      let storeA: MadeStore;
      try {
        storeA = await createStore(accepted.page, tag, "A");
        await accepted.context.storageState({ path: ownerState });
      } finally {
        await accepted.context.close();
      }
      try {
        await use({ ...org, storeA, ownerState });
      } finally {
        rmSync(ownerState, { force: true });
      }
    },
    // `next dev` compiles each route on first use, and an invite and a passkey ceremony follow.
    { scope: "worker", timeout: 240_000 },
  ],

  /** A page on the worker Organization's Owner's personal session. Its context is the test's own. */
  ownerPage: async ({ browser, workerOrg }, use) => {
    const context = await browser.newContext({ baseURL: ORIGIN, storageState: workerOrg.ownerState });
    try {
      await use(await context.newPage());
      // Supabase rotates the refresh token on use: keep the newest for the worker's next test.
      await context.storageState({ path: workerOrg.ownerState });
    } finally {
      await context.close();
    }
  },
});

export { expect } from "@playwright/test";
