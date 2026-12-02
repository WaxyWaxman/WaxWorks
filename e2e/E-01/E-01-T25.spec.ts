// E-01-T25 (docs/qa/e2e-register.md): an Owner who already holds a pick moves to
// the Store they create (E-01 decision 43).
//
// The row consumes the Owner's pick, so it runs on the worker-scoped
// Organization (A-173 (3); fixtures/worker-org.ts), whose Owner holds Store A.
// Another test in the same worker may have moved the pick, so this one sets it
// to A first. Store B carries a tag of its own, so a retry makes a new B.
import { runTag } from "../fixtures/invite";
import { createStore } from "../fixtures/organization";
import { expect, test } from "../fixtures/worker-org";

test.describe("E-01-T25", () => {
  test("(a) on a personal session, the Store an Owner creates becomes their pick", async ({ workerOrg, ownerPage: page }) => {
    test.setTimeout(180_000);
    const A = workerOrg.storeA.tradingName;
    const inSession = page.getByLabel("Store in session");

    // Store A picked (E-01 decision 27).
    await page.goto("/");
    await expect(inSession).toBeVisible({ timeout: 60_000 });
    if ((await inSession.textContent()) !== `${A} · as yourself`) {
      await page.getByRole("button", { name: "Switch Store" }).click();
      await page.getByRole("button", { name: A, exact: true }).click();
    }
    await expect(inSession, "precondition — the Owner holds Store A as their pick").toHaveText(`${A} · as yourself`);

    // The Owner creates Store B from their personal session.
    const B = (await createStore(page, runTag(), "B")).tradingName;

    await page.goto("/");
    await expect(inSession, "E-01 decision 43 — the pick is B at once, though the Owner already held A").toHaveText(`${B} · as yourself`, { timeout: 60_000 });
    await page.getByRole("button", { name: "Switch Store" }).click();
    await expect(page.getByRole("heading", { name: "Which Store?" })).toBeVisible();
    await expect(page.getByRole("button", { name: A, exact: true }), "E-01 decision 43, E-01 decision 27 — Store A is still offered by the picker").toBeVisible();
    await expect(page.getByRole("button", { name: B, exact: true }), "E-01 decision 36 — and so is B").toBeVisible();
  });

  // The row's second clause needs an Owner who holds a PIN at Store A and a
  // personal pick to compare. The worker Organization's Owner is assigned to no
  // Store (O-01 d2: a new Store starts with nobody assigned), and M1's Users
  // area cannot give them initials (no Correct at M1), so cannot assign them or
  // give them a PIN at A. A second Owner added at A with initials and a PIN,
  // invited and accepted, would hold both. That fixture step is not written yet.
  test.fixme("(b) on Store A's store session, Create Store by an Owner's PIN leaves the session on A and the Owner's pick unchanged", async () => {});
});
