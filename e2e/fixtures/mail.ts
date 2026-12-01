// The local mail container, read (A-170: a row that drives a product act sending
// email reads the delivered message from it; A-173 (3): the worker-scoped
// Organization's Owner invite comes from here).
//
// - Its URL comes only from `supabase status`, through the guard: a
//   `GuardedStack` whose `mailUrl` checkTarget refused unless loopback.
// - HTTP GET only — Mailpit's search and its message read. Nothing is deleted:
//   the stack is shared and never reset (A-170), so a message is found by its
//   run-tagged recipient, not by being the only one.
// The technique is tests/auth/a170-mail.test.ts's; e2e/ is its own package
// (A-85), so it is restated here rather than imported.
import { ORIGIN, type GuardedStack } from "./stack";

export interface Delivered {
  subject: string;
  html: string;
  /** Every href in the message, entity-decoded. */
  links: string[];
}

interface Address {
  Address?: string;
}

function mailbox(stack: GuardedStack): string {
  if (!stack.mailUrl) {
    throw new Error("`supabase status` names no mail container: start the stack WITH it (no `-x mailpit`), as A-170's e2e stack runs");
  }
  return stack.mailUrl.replace(/\/+$/, "");
}

async function get<T>(base: string, path: string): Promise<T> {
  const res = await fetch(`${base}${path}`, { method: "GET" });
  if (!res.ok) throw new Error(`mail container GET ${path}: ${res.status}`);
  return (await res.json()) as T;
}

/**
 * The newest message delivered to `email`, polled for up to `timeoutMs`. The
 * recipient is checked on the message itself, not only by the search, so a
 * near-miss address never matches. Throws if none arrives.
 */
export async function deliveredTo(stack: GuardedStack, email: string, timeoutMs = 30_000): Promise<Delivered> {
  const base = mailbox(stack);
  const want = email.toLowerCase();
  const until = Date.now() + timeoutMs;
  for (;;) {
    const found = await get<{ messages?: { ID: string; To?: Address[] }[] }>(base, `/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`);
    const hit = found.messages?.find((m) => (m.To ?? []).some((a) => a.Address?.toLowerCase() === want));
    if (hit) {
      const m = await get<{ Subject: string; HTML: string; To?: Address[] }>(base, `/api/v1/message/${encodeURIComponent(hit.ID)}`);
      if (!(m.To ?? []).some((a) => a.Address?.toLowerCase() === want)) throw new Error(`mail container: message ${hit.ID} is not addressed to ${email}`);
      const links = [...m.HTML.matchAll(/href="([^"]*)"/g)].map((x) => (x[1] ?? "").replace(/&amp;/g, "&"));
      return { subject: m.Subject, html: m.HTML, links };
    }
    if (Date.now() > until) throw new Error(`mail container: nothing delivered to ${email} within ${timeoutMs / 1000}s`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/**
 * The accept link in the invite delivered to `email` (A-116, A-170): exactly
 * one link, to the product's own `/auth/confirm` on the WebAuthn origin, with a
 * token_hash and `type=invite`. Anything else is refused rather than followed.
 */
export async function inviteLink(stack: GuardedStack, email: string): Promise<string> {
  const { links } = await deliveredTo(stack, email);
  if (links.length !== 1) throw new Error(`the invite to ${email} carries ${links.length} links, not one`);
  const url = new URL(links[0]!);
  if (url.origin !== ORIGIN || url.pathname !== "/auth/confirm" || url.searchParams.get("type") !== "invite" || !url.searchParams.get("token_hash")) {
    throw new Error(`the invite to ${email} links to ${url.origin}${url.pathname}?type=${url.searchParams.get("type")}, not ${ORIGIN}/auth/confirm with an invite token`);
  }
  return url.toString();
}
