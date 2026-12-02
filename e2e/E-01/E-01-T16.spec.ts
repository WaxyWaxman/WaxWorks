// E-01-T16 (docs/qa/e2e-register.md): an Owner with no Store lands on Create
// Store.
//
// The row's Needs is an Organization with an invited Owner and no Store: the
// state the worker-scoped Organization passes through before its Store A. So
// this row makes its own Organization through the product
// (fixtures/organization.ts, A-173 (3)) and asserts that state while it lasts.
//
// At M1 the Store-scoped routes are the till (`/`) and the back office
// (`/users`); receiving and settings have no screen yet (architecture §8). The
// Organization screen (`/stores`) is not Store-scoped.
import { expect, test } from "@playwright/test";
import { runTag } from "../fixtures/invite";
import { createOrganization, createStore } from "../fixtures/organization";
import { guard } from "../fixtures/stack";

test("An Owner with no Store lands on Create Store", async ({ browser }) => {
  test.setTimeout(240_000);
  const tag = runTag();
  const { org, accepted } = await createOrganization(browser, guard(), tag);
  const page = accepted.page;
  try {
    // Accepted, signed in, no Store: Create Store, and no Store picked.
    await expect(page, "E-01 decision 35, E-01 decision 36 — the accepted Owner is signed in and lands on Create Store").toHaveURL(/\/stores\/new$/);
    await expect(page.getByRole("heading", { name: "Create Store" })).toBeVisible();
    await expect(page.getByText(org.owner.name, { exact: true }), "S-01 decision 2 — signed in as the invited Owner").toBeVisible();
    await expect(page.getByLabel("Store in session"), "E-01 decision 36 — the personal session opens with no Store picked").toHaveCount(0);

    // Nothing Store-scoped renders: each Store-scoped route sends the Owner back to Create Store.
    for (const route of ["/", "/users"]) {
      await page.goto(route);
      await expect(page, `E-01 decision 36 — ${route} is unreachable while the Organization has no Store`).toHaveURL(/\/stores\/new$/, { timeout: 60_000 });
      await expect(page.getByRole("heading", { name: "Create Store" })).toBeVisible();
    }

    // The Owner creates a Store: it becomes their pick, and the Store-scoped routes open on it.
    const store = await createStore(page, tag, "A");
    await page.goto("/");
    await expect(page.getByLabel("Store in session"), "E-01 decision 36, O-01 decision 2 — the Store the Owner created is their pick").toHaveText(`${store.tradingName} · as yourself`, { timeout: 60_000 });
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Which Store?" }), "E-01 decision 36 — the pick is made, so no picker is forced").toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Create Store" }), "E-01 decision 36 — once a Store exists, Create Store is no longer the landing").toHaveCount(0);
  } finally {
    await accepted.context.close();
  }
});
