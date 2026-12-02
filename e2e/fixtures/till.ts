// The seeded Store's counter, for a row whose Needs is "a Manager with a PIN"
// on a store session (E-01 d26). Everything here goes through the product's own
// screens: the terminal names itself (E-01 d2, terminal_register), and the
// manager-only line is crossed with the seeded Manager's PIN.
//
// Use the CORRECT PIN only: a wrong one is counted toward the Store's throttle
// (E-01 decision 31) and would close the seeded Store's line for every spec
// running beside this one.
import { expect, type Page } from "@playwright/test";

/** The seeded Store's people (supabase/seed.sql block 3). The PIN is a fabricated, seed-only credential (A-101). */
export const SEEDED = {
  manager: { name: "Dev Manager", initials: "DM", pin: "1234" },
  employee: { name: "Dev Employee", initials: "DE" },
} as const;

/**
 * A fresh browser is a new terminal (E-01 d2): the saved store session carries
 * no terminal, so the first screen names one. The till name carries the run's
 * tag; the initials are the seeded Employee's, who is assigned to the seeded
 * Store, unless the caller names someone assigned to another Store.
 */
export async function nameTerminal(page: Page, tag: string, initials: string = SEEDED.employee.initials): Promise<void> {
  await expect(page.getByRole("heading", { name: "Name this terminal" }), "E-01 d2 — a new browser names its terminal").toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Till name").fill(`e2e till ${tag}`);
  await page.getByLabel("Your initials").fill(initials);
  await page.getByRole("button", { name: "Name this terminal" }).click();
  await expect(page.getByRole("heading", { name: "Name this terminal" })).toHaveCount(0);
}

/** The PIN pad at the manager-only line (components/pin/pin-pad.tsx): a region named "Manager PIN". */
export const pinPad = (page: Page) => page.getByRole("region", { name: "Manager PIN" });

/** Types a PIN on the pad's own keys; the pad submits on the fourth digit (E-01 d38). */
export async function typePin(page: Page, pin: string): Promise<void> {
  const pad = pinPad(page);
  for (const d of pin) await pad.getByRole("button", { name: d, exact: true }).click();
}
