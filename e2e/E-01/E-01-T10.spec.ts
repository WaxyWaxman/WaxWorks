// E-01-T10 (docs/qa/e2e-register.md): a store session is scoped to its Store and
// its Organization.
//
// A terminal on Seed Records' store session (E-01 d24, A-87) reads through its
// own session token, as A-173 (1) prescribes — PostgREST with the session's
// token, which is the read path every screen uses. It asks for Seed Records
// Annex (Store B, the same Organization) and for WaxWorks Other (another
// Organization) by every identifier a row carries: id, store number, Store and
// Organization keys. Every read comes back empty. Each table is first shown to
// return the session's own rows, so an empty answer means scoped and not broken.
// The staff session's initials sit on top of the store session as attribution
// (A-87); the reads are made after a staff session opens, and its token carries
// the same Store and Organization as before.
//
// All seeded shapes are only read (A-173 (3); M1-seed-3). The ids come by name
// from seededIds, never as literals.
import { expect, test } from "@playwright/test";
import { signedInAs } from "../fixtures/principals";
import { runTag } from "../fixtures/invite";
import { nameTerminal, SEEDED } from "../fixtures/till";
import { guard, seededIds } from "../fixtures/stack";
import { readAs, sessionToken, tokenClaims, type RecordTable } from "../fixtures/records";

test.use(signedInAs("store"));

test("A store session is scoped to its Store and its Organization", async ({ page, context }) => {
  const stack = guard();
  const ids = seededIds(stack);
  const A = ids.stores.seed;
  const B = ids.stores.annex;
  const other = ids.stores.other;

  // A fresh browser is a new terminal (E-01 d2); loading the shell refreshes the saved session's token.
  await page.goto("/");
  await nameTerminal(page, runTag());

  const before = tokenClaims(await sessionToken(context, stack));
  expect(before, "E-01 decision 24, A-87 — the store session carries its Store and the Organization the Store belongs to").toMatchObject({
    principal: "store",
    store_id: A.id,
    org_id: ids.organizations.dev,
  });

  // Initials on top: a staff session opens on the store session (E-01 d19).
  await page.getByRole("button", { name: "Start my session" }).click();
  await page.getByRole("dialog", { name: "Enter your initials" }).getByLabel("Initials").fill(SEEDED.employee.initials);
  await expect(page.getByLabel("Staff session"), "E-01 decision 19 — the initials open the Employee's session").toHaveText(SEEDED.employee.name);

  const token = await sessionToken(context, stack);
  expect(tokenClaims(token), "A-87 — initials are attribution: the session's Store and Organization do not move").toMatchObject({
    principal: "store",
    store_id: A.id,
    org_id: ids.organizations.dev,
  });

  const rows = (table: RecordTable, filter: Record<string, string> = {}) => readAs(stack, token, table, filter);

  // ── Controls: the session reads its own Store and Organization ──────────────
  const stores = await rows("stores");
  expect(stores.map((s) => s.id), "A-86 — of every Store, a store session reads its own row and no other").toEqual([A.id]);
  const orgs = await rows("organizations");
  expect(orgs.map((o) => o.id), "A-86 — of every Organization, a store session reads its own").toEqual([ids.organizations.dev]);
  for (const table of ["store_settings", "tender_types", "terminals"] as const) {
    expect((await rows(table, { store_id: `eq.${A.id}` })).length, `control — ${table} returns Seed Records' own rows`).toBeGreaterThan(0);
  }
  expect((await rows("users", { org_id: `eq.${ids.organizations.dev}` })).length, "control — users returns WaxWorks Dev's people").toBeGreaterThan(0);
  expect((await rows("store_assignments", { org_id: `eq.${ids.organizations.dev}` })).length, "control — store_assignments returns WaxWorks Dev's").toBeGreaterThan(0);

  // ── Store B, the same Organization: no Store row by any identifier ─────────
  for (const [how, filter] of [
    ["id", { id: `eq.${B.id}` }],
    ["store number", { store_number: `eq.${B.storeNumber}` }],
  ] as const) {
    expect(await rows("stores", filter), `E-01 decision 24, A-86 — Seed Records Annex's stores row by ${how}`).toEqual([]);
  }
  for (const table of ["store_settings", "tender_types", "settings_log", "terminals", "review_flags", "pin_refusals", "pin_line_closures"] as const) {
    expect(await rows(table, { store_id: `eq.${B.id}` }), `E-01 decision 24, A-86 — Seed Records Annex's ${table}`).toEqual([]);
  }

  // ── Another Organization: no row at all ────────────────────────────────────
  for (const [how, filter] of [
    ["id", { id: `eq.${other.id}` }],
    ["store number", { store_number: `eq.${other.storeNumber}` }],
    ["Organization", { org_id: `eq.${ids.organizations.other}` }],
  ] as const) {
    expect(await rows("stores", filter), `E-01 decision 24, A-86 — Other Records' stores row by ${how}`).toEqual([]);
  }
  expect(await rows("organizations", { id: `eq.${ids.organizations.other}` }), "E-01 decision 24, A-86 — WaxWorks Other's organizations row").toEqual([]);
  for (const table of ["users", "store_assignments", "store_settings", "tender_types", "settings_log", "terminals", "review_flags", "pin_refusals", "pin_line_closures"] as const) {
    expect(await rows(table, { org_id: `eq.${ids.organizations.other}` }), `E-01 decision 24, A-86 — WaxWorks Other's ${table}`).toEqual([]);
  }
});
