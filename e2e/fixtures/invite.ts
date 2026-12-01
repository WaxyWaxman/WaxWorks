// Accepting an emailed invite through the product (E-01 d35, d37; A-117), and
// the per-run tag the names and addresses a spec makes carry. The first pieces
// of A-173 (3)'s worker-scoped Organization: the System Administrator creates it
// at /admin/organizations/new, the Owner's invite is read from the mail
// container (fixtures/mail.ts), and this opens its link with Chromium's virtual
// authenticator, creates the passkey and signs the Owner in with it.
//
// The local stack is shared and never reset (A-170), so whatever a spec makes
// accumulates: a run tag keeps one run's people, Organizations and addresses
// apart from every earlier run's.
import { randomBytes } from "node:crypto";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { withAuthenticator, type SavedCredential } from "./passkey";
import { ORIGIN } from "./stack";

/** A short tag for this run's names and addresses: lower-case letters and digits. */
export function runTag(): string {
  return `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
}

/** An address under the seed's `.test` domain that no earlier run used. */
export const taggedEmail = (who: string, tag: string): string => `e2e-${who}-${tag}@seed.waxworks.test`;

export interface Accepted {
  /** A context of its own (baseURL the WebAuthn origin), holding the new personal session. Close it when done. */
  context: BrowserContext;
  /** The page the accept page landed on, signed in with the new passkey. */
  page: Page;
  /** The passkey the authenticator now holds. */
  credential: SavedCredential | undefined;
}

/**
 * Opens an invite's accept link in a fresh context with a virtual authenticator:
 * the link's token opens an enrolment session (A-117, A-131), the person
 * creates a passkey (the page's Server Action confirms it), and the passkey
 * signs them in, leaving /auth/confirm. The link must be on the WebAuthn origin
 * (fixtures/mail.ts's inviteLink checks it).
 */
export async function acceptInvite(browser: Browser, link: string): Promise<Accepted> {
  if (new URL(link).origin !== ORIGIN) throw new Error(`an invite link must be on ${ORIGIN}; refused ${new URL(link).origin}`);
  const context = await browser.newContext({ baseURL: ORIGIN });
  const a = await withAuthenticator(context);
  await a.page.goto(link);
  await expect(a.page.getByRole("heading", { name: "Create your passkey" }), "E-01 d37 — the invite's link opened an enrolment session").toBeVisible({ timeout: 60_000 });
  await a.page.getByRole("button", { name: "Create a passkey" }).click();
  await a.page.waitForURL((u) => !u.pathname.startsWith("/auth/confirm"), { timeout: 60_000 });
  const [credential] = await a.credentials();
  return { context, page: a.page, credential };
}
