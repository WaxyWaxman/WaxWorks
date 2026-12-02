// A-173 (3): an Organization made THROUGH THE PRODUCT, for a spec that consumes
// a principal or Store state. The seeded System Administrator creates it at
// /admin/organizations/new (A-111), the product sends the first Owner's invite
// to the local mail container, the Owner accepts it with a virtual
// authenticator's passkey (fixtures/invite.ts), and the Owner creates the Stores
// the spec needs at /stores/new (O-01 d2).
//
// S-01-T2 walks these steps as its own subject and asserts each one. Here they
// are a fixture: each step checks only that it arrived, so a failure names
// the step that failed.
//
// The local stack is never reset (A-170). Names and addresses carry the run's
// tag, and what is made accumulates (A-173 consequence 3).
import { randomBytes } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import { acceptInvite, taggedEmail, type Accepted } from "./invite";
import { inviteLink } from "./mail";
import { storageStatePath } from "./principals";
import { ORIGIN, type GuardedStack } from "./stack";

export interface MadeOrganization {
  tag: string;
  name: string;
  owner: { name: string; email: string };
}

export interface MadeStore {
  tradingName: string;
  /** The store account (M-06 d70): a store session signs in with these. */
  accountEmail: string;
  password: string;
}

/**
 * The System Administrator creates an Organization and its first Owner is
 * invited. The Owner accepts in a context of their own, which the caller must
 * close. The Owner holds no Store, so they land on Create Store (E-01 d36).
 */
export async function createOrganization(browser: Browser, stack: GuardedStack, tag: string): Promise<{ org: MadeOrganization; accepted: Accepted }> {
  const org: MadeOrganization = { tag, name: `E2E Org ${tag}`, owner: { name: `E2E Owner ${tag}`, email: taggedEmail("owner", tag) } };

  const admin = await browser.newContext({ baseURL: ORIGIN, storageState: storageStatePath("sysadmin") });
  try {
    const page = await admin.newPage();
    await page.goto("/admin/organizations/new");
    const form = page.getByRole("main");
    await expect(form.getByRole("heading", { name: "Create Organization" }), "fixture — the System Administrator reaches onboarding").toBeVisible({ timeout: 60_000 });
    await form.getByLabel("Organization name").fill(org.name);
    await form.getByLabel("First Owner's name").fill(org.owner.name);
    await form.getByLabel("First Owner's email").fill(org.owner.email);
    await form.getByRole("button", { name: "Create Organization" }).click();
    await expect(form.getByRole("status"), "fixture — the Organization is created").toContainText(org.name, { timeout: 60_000 });
  } finally {
    await admin.close();
  }

  const accepted = await acceptInvite(browser, await inviteLink(stack, org.owner.email));
  await expect(accepted.page, "fixture — the new Owner is signed in and holds no Store").toHaveURL(/\/stores\/new$/, { timeout: 60_000 });
  return { org, accepted };
}

/** The Owner creates a Store at /stores/new. The Store they create becomes their pick (E-01 d36, d43). */
export async function createStore(page: Page, tag: string, label: string): Promise<MadeStore> {
  const store: MadeStore = {
    tradingName: `E2E Store ${label} ${tag}`,
    accountEmail: taggedEmail(`store${label.toLowerCase()}`, tag),
    password: randomBytes(18).toString("base64url"),
  };
  if (!new URL(page.url()).pathname.endsWith("/stores/new")) await page.goto("/stores/new");
  await expect(page.getByRole("heading", { name: "Create Store" })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Trading name").fill(store.tradingName);
  await page.getByLabel("Store account email").fill(store.accountEmail);
  await page.getByLabel("Store account password").fill(store.password);
  await page.getByRole("button", { name: "Create Store" }).click();
  await expect(page.getByRole("region", { name: `${store.tradingName} created` }), `fixture — Store ${label} is created`).toBeVisible({ timeout: 60_000 });
  return store;
}
