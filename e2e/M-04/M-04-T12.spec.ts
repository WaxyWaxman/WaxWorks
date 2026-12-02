// M-04-T12 (docs/qa/e2e-register.md): a Manager's reach is the Employees of their
// own Stores.
//
// A = Seed Records, B = Seed Records Annex, both WaxWorks Dev's (M1-seed-3).
// Dev Manager is assigned to A only; Dev Owner is WaxWorks Dev's Owner. Each
// signs in on their own personal session, where the Users area asks for no PIN
// (E-01 d27, M-04 d31) and what it offers follows who crossed (M-04 d30).
//
// Not asserted here: the row's write-path clause — a Manager's call to add a
// Manager, or to add at B, is refused by role in the function and not merely
// absent from the screen (M-04 d30). The screen does not offer either call, and
// e2e/ makes no write of its own (A-171, A-173 (1)). pgTAP
// `supabase/tests/0032_m04_user_admin_rules.test.sql` row 13 holds it; this row
// asserts the screen and the adds it does offer.
//
// What this spec adds stays in WaxWorks Dev, since the local stack is never reset
// (A-170). The names, initials and addresses carry this run's tag. No seeded
// session ends and no pick moves (A-173 (3)). A principal with no pick yet is
// given A, its first pick, which is the same on every run. The Owner's Manager goes to B
// with a PIN no seeded Manager holds. A PIN is unique per Store (M-04 d40), so a
// clash with an earlier run's Manager at B is refused, which is a test failure.
import { randomInt } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { signedInAs } from "../fixtures/principals";
import { runTag, taggedEmail } from "../fixtures/invite";
import { pinPad } from "../fixtures/till";
import { SEEDED_STORES } from "../fixtures/stack";

const A = SEEDED_STORES.seed;
const B = SEEDED_STORES.annex;
const OTHER = SEEDED_STORES.other;

const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + randomInt(26))).join("");
/** A PIN that is none of the seeded Managers' (seed.sql: 1234, 2345, 3456). */
const freshPin = (): string => {
  for (;;) {
    const p = String(randomInt(10_000)).padStart(4, "0");
    if (!["1234", "2345", "3456"].includes(p)) return p;
  }
};

async function openUsers(page: Page) {
  await page.goto("/users");
  const users = page.getByRole("heading", { name: "Users" });
  // A personal session with no Store picked asks which first (E-01 d27). The pick is A for both principals, the
  // seeded Manager's one Store: the same first pick on every run, never a move between Stores (A-173 (3)).
  const picker = page.getByRole("heading", { name: "Which Store?" });
  await expect(users.or(picker)).toBeVisible({ timeout: 60_000 });
  if (await picker.isVisible()) await page.getByRole("button", { name: A, exact: true }).click();
  await expect(users, "M-04 decision 31 — a personal session opens the Users area").toBeVisible();
  await expect(pinPad(page), "E-01 decision 27 — a personal session asks for no PIN").toHaveCount(0);
  return page.getByRole("form", { name: "Add a person" });
}

type Form = Awaited<ReturnType<typeof openUsers>>;
const storeBox = (form: Form, name: string) => form.getByRole("group", { name: "Stores" }).getByRole("checkbox", { name, exact: true });

async function addEmployee(page: Page, form: Form, name: string, store: string) {
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Initials").fill(letters());
  await storeBox(form, store).check();
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(form.getByRole("status"), `M-04 decision 30 — the Employee at ${store} is added`).toHaveText(`Added ${name}.`);
  const row = page.getByRole("region", { name });
  await expect(row).toBeVisible();
  await expect(row.getByText("Employee", { exact: true })).toBeVisible();
  await expect(row.getByText(store, { exact: true }), `M-04 decision 30 — assigned to ${store}`).toBeVisible();
}

test.describe("M-04-T12", () => {
  test.describe("(a) a Manager assigned to A only", () => {
    test.use(signedInAs("manager"));

    test("A Manager's reach is the Employees of their own Stores", async ({ page }) => {
      const tag = runTag();
      const form = await openUsers(page);

      // Add a Manager: not offered. The role is fixed at Employee (M-04 d30).
      await expect(form.getByText("Role: Employee"), "M-04 decision 30 — a Manager adds Employees only").toBeVisible();
      await expect(form.getByRole("radio"), "M-04 decision 30 — no Manager or Owner role is offered to a Manager").toHaveCount(0);

      // Add at B: not offered. Only the Manager's own Store is listed.
      await expect(storeBox(form, A), "M-04 decision 30 — the Manager's own Store is offered").toBeVisible();
      await expect(storeBox(form, B), "M-04 decision 30 — a Store of the Organization the Manager is not assigned to is not offered").toHaveCount(0);
      await expect(storeBox(form, OTHER), "A-86 — another Organization's Store is not offered").toHaveCount(0);

      // Add an Employee at A: accepted.
      await addEmployee(page, form, `E2E Reach A ${tag}`, A);
    });
  });

  test.describe("(b) an Owner", () => {
    test.use(signedInAs("owner"));

    test("As an Owner all three succeed", async ({ page }) => {
      const tag = runTag();
      const form = await openUsers(page);

      for (const role of ["Employee", "Manager", "Owner"]) {
        await expect(form.getByRole("radio", { name: role }), `M-04 decision 30 — an Owner is offered ${role}`).toBeVisible();
      }
      await expect(storeBox(form, A), "M-04 decision 30 — an Owner is offered every Store of the Organization").toBeVisible();
      await expect(storeBox(form, B)).toBeVisible();
      await expect(storeBox(form, OTHER), "A-86 — and none of another Organization").toHaveCount(0);

      await addEmployee(page, form, `E2E Owner A ${tag}`, A);
      await addEmployee(page, form, `E2E Owner B ${tag}`, B);

      // A Manager: creating one is Owner-only (M-04 d30). It is invited (M-04 d29) and holds a PIN (M-04 d35).
      const manager = `E2E Owner Mgr ${tag}`;
      await form.getByRole("radio", { name: "Manager" }).check();
      await form.getByLabel("Name").fill(manager);
      await form.getByLabel("Initials").fill(letters());
      await storeBox(form, B).check();
      await form.getByLabel(/^Email/).fill(taggedEmail("mgr", tag));
      await form.getByLabel("PIN").fill(freshPin());
      await form.getByRole("button", { name: "Add", exact: true }).click();
      await expect(form.getByRole("status"), "M-04 decision 30 — the Owner's Manager is added, and invited").toHaveText(`Added ${manager}. An invite was sent.`);
      const row = page.getByRole("region", { name: manager });
      await expect(row.getByText("Manager", { exact: true })).toBeVisible();
      await expect(row.getByText(B, { exact: true })).toBeVisible();
    });
  });
});
