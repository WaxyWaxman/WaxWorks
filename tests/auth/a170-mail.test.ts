// M1-e2e-sign-in (D) rows 3–5 — what Auth actually mails on the local stack (A-170).
//
// What test:repo cannot show: that the CLI hands the templates and site_url to
// Auth, so an invite sent through Auth — by A-91's own port, `authAdminOver` in
// apps/web/lib/supabase/service.ts, the seam A-126's suites reach the local stack
// through (finding 7: no second copy of the call to drift from it) — arrives with a link to
// the product's own accept page on the WebAuthn origin; and that a suite's worth
// of invites is not refused by the hourly email limit. The message is read from
// the mail container's API, as an end-to-end row whose subject is a send reads it
// (A-170).
//
// Needs a stack started WITH its mail container. Started with `-x mailpit` — the
// local exclusion list and CI's database job today — `supabase status` names no
// mail URL and these rows are skipped, saying so; they are not passed.
import { createClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import { ACCEPT } from "../../apps/web/lib/routes";
import { authAdminOver } from "../../apps/web/lib/supabase/service";
import { deleteAuthUser, local, runId } from "./harness";

const ORIGIN = "http://localhost:3000";
const stack = local();
const mail = stack.mailUrl;
if (!mail) console.warn("a170-mail: SKIPPED — `supabase status` names no mail container; start Supabase without `-x mailpit` to run M1-e2e-sign-in rows 3–5");

/** A-91's Auth admin port over the local stack's service role, as a Server Action builds it (serviceAuthAdmin) with this stack's keys. */
const port = authAdminOver(
  () => createClient(stack.url, stack.secretKey, { auth: { persistSession: false, autoRefreshToken: false } }),
  () => ({ url: stack.url, publishableKey: stack.publishableKey }),
  `${ORIGIN}${ACCEPT}`,
);
const run = runId();
const created: string[] = [];
const messages: string[] = [];

/** Invites `email` through the port's `invite` — the call A-91's Server Action makes — answering the Auth user id or the error class. */
async function invite(email: string): Promise<{ id: string | null; error: string | null }> {
  const sent = await port.invite(email);
  if (!sent.ok) return { id: null, error: sent.errorClass };
  created.push(sent.authUserId);
  return { id: sent.authUserId, error: null };
}

/** The delivered message to `email`, polled from Mailpit's API for up to 10 seconds; null if none arrives. */
async function delivered(email: string): Promise<{ subject: string; html: string } | null> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const found = (await res.json()) as { messages?: { ID: string }[] };
    const id = found.messages?.[0]?.ID;
    if (id) {
      messages.push(id);
      const m = (await (await fetch(`${mail}/api/v1/message/${id}`)).json()) as { Subject: string; HTML: string };
      return { subject: m.Subject, html: m.HTML };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

/** Every href in a delivered message, entity-decoded. */
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => (m[1] ?? "").replace(/&amp;/g, "&"));

afterAll(async () => {
  for (const id of created) await deleteAuthUser(id);
  if (mail && messages.length) await fetch(`${mail}/api/v1/messages`, { method: "DELETE", body: JSON.stringify({ IDs: messages }) });
});

describe.skipIf(!mail)("A-170, A-116 — an invite sent through Auth is delivered with a link to the product's own /auth/confirm?token_hash=…&type=invite (row 3)", () => {
  it("the delivered invitation carries exactly one link: path /auth/confirm, a token_hash and type=invite", async () => {
    const email = `a170-invite-${run}@seed.waxworks.test`;
    const sent = await invite(email);
    expect(sent.error).toBeNull();
    const msg = await delivered(email);
    expect(msg, "no message delivered to the mail container").not.toBeNull();
    const links = hrefs(msg!.html);
    expect(links).toHaveLength(1);
    const url = new URL(links[0]!);
    expect(url.pathname).toBe("/auth/confirm");
    expect(url.searchParams.get("token_hash")).toMatch(/^\w{20,}$/);
    expect(url.searchParams.get("type")).toBe("invite");
    expect([...url.searchParams.keys()].sort()).toEqual(["token_hash", "type"]);
  });
});

describe.skipIf(!mail)("A-170 — the delivered link lands on the WebAuthn origin http://localhost:3000, where the passkey's RP can be used (row 4)", () => {
  it("the invitation's link has origin http://localhost:3000", async () => {
    const email = `a170-origin-${run}@seed.waxworks.test`;
    expect((await invite(email)).error).toBeNull();
    const msg = await delivered(email);
    expect(msg, "no message delivered to the mail container").not.toBeNull();
    expect(new URL(hrefs(msg!.html)[0] ?? "about:blank").origin).toBe(ORIGIN);
  });
});

describe.skipIf(!mail)("A-170 — more than two invites within the hour all deliver: the local email limit leaves room for a suite (row 5)", () => {
  it("three invites sent back to back are each accepted by Auth and each delivered", async () => {
    const emails = [1, 2, 3].map((n) => `a170-limit-${n}-${run}@seed.waxworks.test`);
    const results: { email: string; error: string | null; delivered: boolean }[] = [];
    for (const email of emails) {
      const sent = await invite(email);
      results.push({ email, error: sent.error, delivered: sent.error ? false : (await delivered(email)) !== null });
    }
    expect(results).toEqual(emails.map((email) => ({ email, error: null, delivered: true })));
  });
});
