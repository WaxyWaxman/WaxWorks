// S-01-T2 (docs/qa/e2e-register.md): onboarding creates an Organization and
// invites its first Owner.
//
// The seeded System Administrator creates an Organization at
// /admin/organizations/new (A-111). The product's own send delivers the Owner's
// invite to the local mail container, and this row reads it there (A-170: a
// row whose subject is the send reads the delivered message; a generated link
// would pass with a wrong redirect). The Owner opens it in a browser of their
// own with a virtual authenticator, creates a passkey, holds no Store, and
// creates the first Store themselves. These are A-173 (3)'s worker-scoped
// Organization steps, done once, as this row's subject.
//
// The stack is shared and never reset (A-170): the Organization, the Owner's
// address, the Store and its store account carry this run's tag.
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signedInAs } from "../fixtures/principals";
import { acceptInvite, runTag, taggedEmail } from "../fixtures/invite";
import { inviteLink } from "../fixtures/mail";
import { guard } from "../fixtures/stack";

test.use(signedInAs("sysadmin"));

// Blocked 2026-11-30 on a product defect, not this spec: the seeded System
// Administrator's fabricated id (`00000000-0000-0000-5eed-000000000001`,
// supabase/seed.sql:55, A-110) is not an RFC 4122 UUID, and the contract's
// `sysadminHeader.p_actor_user_id: z.string().uuid()`
// (packages/contracts/src/wrapper.ts) refuses it before the call, so every S
// act of the seeded System Administrator answers `invalid_input` ("Check the
// fields"). The mail, invite and passkey steps below have not yet run against
// a live stack. Lift the fixme when the id or the contract is fixed.
// 2026-11-30: both are being fixed — M1-seed-2 (the seed's id is now
// RFC-form) and M1-contracts-4 (#341, z.guid()). The fixme comes out in a
// QA change once this spec has passed against a live stack.
test.fixme(true, "the seeded System Administrator id fails the contract's uuid() check — see the comment above");

test("Onboarding creates an Organization and invites its first Owner", async ({ page, browser }) => {
  // `next dev` compiles each route on its first request; an invite and a passkey ceremony follow.
  test.setTimeout(180_000);
  const stack = guard(); // the mail container's URL, from `supabase status` and only if loopback
  const tag = runTag();
  const organization = `E2E Org ${tag}`;
  const owner = `E2E Owner ${tag}`;
  const ownerEmail = taggedEmail("owner", tag);
  const tradingName = `E2E Store ${tag}`;

  await page.goto("/admin/organizations/new");
  const form = page.getByRole("main");
  await expect(form.getByRole("heading", { name: "Create Organization" }), "S-01 decision 2 — onboarding is a System Administrator's act").toBeVisible({ timeout: 60_000 });

  // What the form asks for: a name, and the first Owner's name and email — nothing else.
  await expect(form.getByRole("textbox"), "S-01 decision 2 — the Organization's name and its first Owner's name and email").toHaveCount(3);
  await expect(form.getByLabel("Organization name")).toBeVisible();
  await expect(form.getByLabel("First Owner's name")).toBeVisible();
  await expect(form.getByLabel("First Owner's email")).toBeVisible();
  await expect(form.getByLabel(/password/i), "S-01 decision 2, M-04 decision 29 — a password is never typed by the administrator").toHaveCount(0);
  await expect(form.getByLabel(/initials/i), "S-01 decision 5 — no initials are asked for at onboarding").toHaveCount(0);

  await form.getByLabel("Organization name").fill(organization);
  await form.getByLabel("First Owner's name").fill(owner);
  await form.getByLabel("First Owner's email").fill(ownerEmail);
  await form.getByRole("button", { name: "Create Organization" }).click();
  await expect(form.getByRole("status"), "S-01 decision 2 — the Organization is created").toContainText(organization, { timeout: 60_000 });

  // The Owner is invited by email: the product's own send, read from the mail container.
  const link = await inviteLink(stack, ownerEmail);
  expect(new URL(link).searchParams.get("type"), "S-01 decision 2, M-04 decision 29 — the first Owner is sent an invite to set their own credential").toBe("invite");

  // The Owner accepts it in a browser of their own: a passkey, made by them (M-04 d29 as E-01 d33 amends it).
  const accepted = await acceptInvite(browser, link);
  try {
    const ownerPage = accepted.page;
    expect(accepted.credential, "M-04 decision 29 — the holder creates their own passkey from the invite").toBeDefined();

    // Signed in, holding no Store: an Owner with no Store lands on Create Store (E-01 d36).
    await expect(ownerPage, "M-04 decision 27, S-01 decision 2 — the new Owner holds no Store, so lands on Create Store").toHaveURL(/\/stores\/new$/, { timeout: 60_000 });
    await expect(ownerPage.getByRole("heading", { name: "Create Store" })).toBeVisible({ timeout: 60_000 });
    await expect(ownerPage.getByText(owner, { exact: true }), "S-01 decision 2 — signed in as the invited Owner").toBeVisible();
    await expect(ownerPage.getByRole("region", { name: "Manager PIN" }), "E-01 decision 27 — a personal session is asked for no PIN").toHaveCount(0);

    // The Owner creates the first Store themselves (S-01 d2, O-01 d2).
    await ownerPage.getByLabel("Trading name").fill(tradingName);
    await ownerPage.getByLabel("Store account email").fill(taggedEmail("store", tag));
    await ownerPage.getByLabel("Store account password").fill(randomBytes(18).toString("base64url"));
    await ownerPage.getByRole("button", { name: "Create Store" }).click();
    const created = ownerPage.getByRole("region", { name: `${tradingName} created` });
    await expect(created, "S-01 decision 2 — the Owner creates the Organization's first Store themselves").toBeVisible({ timeout: 60_000 });
    await expect(created.getByText("Store ID"), "O-01 decision 2 — the Store ID is minted by the system").toBeVisible();
  } finally {
    await accepted.context.close();
  }
});
