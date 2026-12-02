// E-01-T25 (docs/qa/e2e-register.md): an Owner who already holds a pick moves to
// the Store they create (E-01 decision 43).
//
// The row consumes the Owner's pick, so it runs on the worker-scoped
// Organization (A-173 (3); fixtures/worker-org.ts), whose Owner holds Store A.
// Another test in the same worker may have moved the pick, so this one sets it
// to A first. Store B carries a tag of its own, so a retry makes a new B.
//
// Clause two needs an Owner who holds Store A with initials and a PIN. The
// worker Organization's Owner holds no Store (O-01 d2: a new Store starts with
// nobody assigned), so the test has them add a second Owner at A, who accepts
// the invite with a passkey (fixtures/organization.ts addOwner).
import { runTag } from "../fixtures/invite";
import { addOwner, createStore, storeSession } from "../fixtures/organization";
import { readAs, sessionToken, tokenClaims } from "../fixtures/records";
import { guard } from "../fixtures/stack";
import { nameTerminal, pinPad, typePin } from "../fixtures/till";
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

  test("(b) on Store A's store session, Create Store by an Owner's PIN leaves the session on A and the Owner's pick unchanged", async ({ workerOrg, ownerPage, browser }) => {
    // Two passkey ceremonies, an invite, and a Store.
    test.setTimeout(240_000);
    const stack = guard();
    const tag = runTag();
    const A = workerOrg.storeA;

    // An Owner who can cross A's manager-only line: one holding A, with initials and a PIN (M-04 d34, d35).
    // The worker Organization's Owner holds no Store (O-01 d2), so they add one. Each run adds its own.
    const second = await addOwner(ownerPage, browser, stack, tag, A);
    const store = await storeSession(browser, A);
    try {
      // That Owner's personal pick is A (E-01 d27).
      const personal = second.accepted.page;
      const inSession = personal.getByLabel("Store in session");
      await personal.goto("/");
      const picker = personal.getByRole("heading", { name: "Which Store?" });
      await expect(inSession.or(picker)).toBeVisible({ timeout: 60_000 });
      if (await picker.isVisible()) await personal.getByRole("button", { name: A.tradingName, exact: true }).click();
      await expect(inSession, "precondition — the second Owner's personal pick is Store A").toHaveText(`${A.tradingName} · as yourself`);

      // Store A's store session: a terminal named with the second Owner's initials, and the session's claims.
      const page = store.page;
      await nameTerminal(page, tag, second.initials);
      const before = tokenClaims(await sessionToken(store.context, stack));
      expect(before, "E-01 decision 24 — a store session on Store A").toMatchObject({ principal: "store" });

      // Create Store, authorised by the second Owner's PIN at A's manager-only line.
      await page.goto("/stores");
      await expect(pinPad(page), "E-01 decision 26 — on a store session the line asks for a PIN").toBeVisible({ timeout: 60_000 });
      await typePin(page, second.pin);
      await expect(page.getByRole("heading", { name: "Stores" }), "O-01 decision 1 — the Owner's PIN opens the Organization screen").toBeVisible();
      await page.getByRole("link", { name: "Create Store" }).click();
      // Create Store may ask for the PIN again. No decision says the Organization screen is crossed once for
      // both of its pages (M-04 d24 says it of User administration). The same, correct PIN is typed.
      const createHeading = page.getByRole("heading", { name: "Create Store" });
      await expect(createHeading.or(pinPad(page))).toBeVisible({ timeout: 60_000 });
      if (await pinPad(page).isVisible()) await typePin(page, second.pin);
      await expect(createHeading).toBeVisible({ timeout: 60_000 });
      // With no staff session open, the submit asks whose act it is (E-01 d5): the second Owner's initials.
      const C = (await createStore(page, runTag(), "C", { initials: second.initials })).tradingName;

      // The store session stays on A: the same Store in its claims, and A is the only Store it reads.
      await page.goto("/");
      const after = await sessionToken(store.context, stack);
      expect(tokenClaims(after).store_id, "E-01 decision 43, E-01 decision 27 — the store session stays on Store A").toBe(before.store_id);
      const stores = await readAs<{ trading_name: string }>(stack, after, "stores");
      expect(stores.map((s) => s.trading_name), `E-01 decision 43 — the store session reads Store A, not ${C}`).toEqual([A.tradingName]);

      // And the Owner whose PIN it was keeps their personal pick.
      await personal.goto("/");
      await expect(inSession, "E-01 decision 43 — the authorising Owner's personal pick is unchanged").toHaveText(`${A.tradingName} · as yourself`, { timeout: 60_000 });
    } finally {
      await store.context.close();
      await second.accepted.context.close();
    }
  });
});
