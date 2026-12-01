// M-04-T1 (docs/qa/e2e-register.md): Add normalises and refuses a duplicate;
// authorisation is asked once for the screen.
//
// On the seeded Store's store session, the Users area is crossed once with the
// seeded Manager's PIN (M-04 d24, d31; E-01 d26). Adding a person writes the
// seeded Store, and the local stack is never reset (A-170), so the initials and
// names are this run's: three random letters, typed lower-case with spaces
// round them, and stored upper-case (M-04 d20, A-55). On a store session Add
// makes an Employee only (M-04 d58), so no invite is sent.
import { randomInt } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signedInAs } from "../fixtures/principals";
import { runTag, taggedEmail } from "../fixtures/invite";
import { nameTerminal, pinPad, SEEDED, typePin } from "../fixtures/till";

test.use(signedInAs("store"));

const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(97 + randomInt(26))).join("");

test("Add normalises and refuses a duplicate", async ({ page }) => {
  const tag = runTag();
  const typed = letters(); // lower case, e.g. "qzk"
  const stored = typed.toUpperCase();
  const first = `E2E First ${tag}`;
  const second = `E2E Second ${tag}`;

  // Every PIN check the screen makes; the line must ask once (M-04 d24).
  const pinChecks: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.endsWith("/rpc/manager_authorize_pin")) pinChecks.push(r.url());
  });

  await page.goto("/users");
  await nameTerminal(page, tag);

  // A staff session, so each Add is attributed without an inline prompt (E-01 d5).
  await page.getByRole("button", { name: "Start my session" }).click();
  await page.getByRole("dialog", { name: "Enter your initials" }).getByLabel("Initials").fill(SEEDED.employee.initials);
  await expect(page.getByLabel("Staff session"), "E-01 d19 — the initials open the Employee's session").toHaveText(SEEDED.employee.name);

  // The crossing: on a store session it is always asked, by PIN (M-04 d24, d31; E-01 d26).
  await expect(pinPad(page), "M-04 decision 31 — on a store session the Users area asks for a PIN").toBeVisible();
  await expect(page.getByRole("heading", { name: "Users" })).toHaveCount(0);
  await typePin(page, SEEDED.manager.pin);
  await expect(page.getByRole("heading", { name: "Users" }), "M-04 decision 24 — the PIN opens the screen as a whole").toBeVisible();
  await expect(pinPad(page)).toHaveCount(0);

  const form = page.getByRole("form", { name: "Add a person" });
  const add = async (name: string, initials: string) => {
    await form.getByLabel("Name").fill(name);
    await form.getByLabel("Initials").fill(initials);
    await form.getByLabel(/^Email/).fill(taggedEmail(name.split(" ")[1]!.toLowerCase(), tag));
    await form.getByRole("button", { name: "Add", exact: true }).click();
  };

  // First Add: " qzk " is kept as "QZK".
  await add(first, ` ${typed} `);
  const row = page.getByRole("region", { name: first });
  await expect(row, "M-04 decision 13 — the first Add of these initials is accepted").toBeVisible();
  await expect(row.getByText(stored, { exact: true }), `M-04 decision 20, A-55 — " ${typed} " is stored trimmed and upper-cased as ${stored}`).toBeVisible();
  await expect(row.getByText(` ${typed} `, { exact: true }), "M-04 decision 20 — what was typed is not what is kept").toHaveCount(0);

  // Second Add of the same initials, lower case: refused while the first holder is active, naming them.
  await add(second, typed);
  const refusal = form.getByRole("alert");
  await expect(refusal, `M-04 decision 13, decision 20 — "${typed}" is the same initials as ${stored} and is refused`).toBeVisible();
  await expect(refusal, "M-04 decision 13 — initials are not secret, and the refusal names the holder").toContainText(first);
  await expect(page.getByRole("region", { name: second }), "M-04 decision 13 — a duplicate is refused at creation").toHaveCount(0);

  // Authorisation was asked once for the screen, not again for the second Add.
  await expect(pinPad(page), "M-04 decision 24 — the second Add asks for no PIN").toHaveCount(0);
  expect(pinChecks, "M-04 decision 24, decision 31 — the PIN pad was submitted once for the whole screen").toHaveLength(1);
});
