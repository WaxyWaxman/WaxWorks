// O-01-T1 (docs/qa/e2e-register.md): the Organization screen is Owner-only.
//
// On the product the Organization screen is M1's `/stores` (A-111; the register
// row's 2026-11-30 note): the manager-only line, then O-01 d1's second question,
// *is this an Owner?* (components/org/owner-only.tsx).
//
// Not asserted here: the row's write-path clause — a Manager's call to create a
// Store is refused by role in the function (O-01 d1, M-04 d30). pgTAP
// `supabase/tests/0051_o01_store_functions.test.sql` holds it; this row
// asserts the screen.
//
// Alerts are filtered by text: Next.js's route announcer is also an alert.
//
// Only the correct PIN is typed: a wrong one counts toward the seeded Store's
// throttle (E-01 decision 31) and would disturb the specs running beside this.
import { expect, test } from "@playwright/test";
import { signedInAs } from "../fixtures/principals";
import { runTag } from "../fixtures/invite";
import { nameTerminal, pinPad, SEEDED, typePin } from "../fixtures/till";

test.describe("O-01-T1", () => {
  test.describe("(a) a Manager, by PIN on the store session", () => {
    test.use(signedInAs("store"));

    test("The Organization screen is Owner-only", async ({ page }) => {
      await page.goto("/stores");
      await nameTerminal(page, runTag());

      await expect(pinPad(page), "E-01 decision 26 — on a store session the line asks for a PIN").toBeVisible();
      await typePin(page, SEEDED.manager.pin);
      await expect(pinPad(page), "E-01 decision 26 — the Manager's PIN opens the line").toHaveCount(0);

      const refusal = page.getByRole("alert").filter({ hasText: "Owner-only" });
      await expect(refusal, "O-01 decision 1 — past the line, the screen asks *is this an Owner?* and refuses a Manager").toBeVisible();
      await expect(refusal, "O-01 decision 1, M-04 decision 30 — the refusal names the Manager who crossed").toContainText(SEEDED.manager.name);
      await expect(refusal, "O-01 decision 1 — and says why: they are a Manager").toContainText("a Manager");
      await expect(page.getByRole("heading", { name: "Stores" }), "O-01 decision 1 — nothing of the Organization screen is drawn for a Manager").toHaveCount(0);
      await expect(page.getByRole("link", { name: "Create Store" })).toHaveCount(0);
    });
  });

  test.describe("(b) an Owner on a personal session", () => {
    test.use(signedInAs("owner"));

    test("The Organization screen is Owner-only", async ({ page }) => {
      await page.goto("/stores");
      await expect(page.getByRole("heading", { name: "Stores" }), "O-01 decision 1 — the Owner reaches the Organization screen").toBeVisible({ timeout: 60_000 });
      await expect(pinPad(page), "E-01 decision 27 — a personal session asks for no PIN at the line").toHaveCount(0);
      await expect(page.getByRole("dialog"), "E-01 decision 27 — nor for initials").toHaveCount(0);
      await expect(page.getByRole("alert").filter({ hasText: "Owner-only" }), "O-01 decision 1 — an Owner is not refused").toHaveCount(0);
      await expect(page.getByRole("link", { name: "Create Store" })).toBeVisible();
    });
  });
});
