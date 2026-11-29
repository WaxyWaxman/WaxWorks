// E-01 U M1's integration halves, against local Supabase (`supabase start`):
// this order's own adapters — the AuthPort over supabase-js, the real
// WaxClient, re-resolution, the enrolment confirmation — meeting the real Auth,
// hook and definer functions. Fixtures are tests/auth's (A-126), each run its
// own Organization, cleaned up after. Run: `pnpm --filter @waxworks/web test:integration`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { actor_resolve, ContractError, manager_authorize_pin, terminal_register, type WaxClient } from "@waxworks/contracts";
import { createSupabaseWaxClient } from "@waxworks/contracts/supabase";
import { authCall, linkSession, local, read, runId } from "../../../tests/auth/harness";
import { makeOrg, type Org } from "../../../tests/auth/fixtures";
import { passkeyPage } from "../../../tests/auth/browser";
import { claimsFrom } from "@/lib/auth/claims";
import { confirmEnrolment } from "@/lib/enrolment/confirm";
import { countPasskeys, serviceWaxClient } from "@/lib/supabase/service";
import { createSupabaseAuthPort } from "@/lib/auth/supabase-port";
import type { AuthPort } from "@/lib/auth/port";
import { reresolve } from "@/lib/session/reresolve";

function browser(): { supabase: SupabaseClient; auth: AuthPort; wax: WaxClient } {
  const s = local();
  const supabase = createClient(s.url, s.publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return { supabase, auth: createSupabaseAuthPort(supabase), wax: createSupabaseWaxClient(supabase) };
}

async function refusal(p: Promise<unknown>): Promise<ContractError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ContractError) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

/** A link's token_hash, as the email would carry it to the accept page (A-116). */
async function linkHash(email: string): Promise<string> {
  const r = await authCall("/admin/generate_link", { key: "secret", body: { type: "magiclink", email } });
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  return (r.body.hashed_token ?? (r.body.properties as Record<string, unknown>).hashed_token) as string;
}

let org: Org;

beforeAll(async () => {
  org = await makeOrg(runId(), [
    { key: "manager", role: "manager", initials: "MM", stores: ["A"], pin: "1234" },
    { key: "jo", role: "employee", initials: "JD", stores: ["A"] },
    { key: "bea", role: "employee", initials: "BB", stores: ["B"] },
    { key: "closed", role: "owner", initials: "OC", stores: [], enrolment: false },
    { key: "newcomer", role: "manager", initials: "NC", stores: ["A"] },
  ]);
});

afterAll(async () => {
  await org?.cleanup();
});

describe("E-01 d24 — a store session opens with the store account's email and password; sign-out ends it (E-01-T9)", () => {
  it("E-01 d24 — sign in, a wrong password refused, sign-out ends the session", async () => {
    const b = browser();
    expect(await b.auth.signInWithPassword(org.storeAccount.email, "not-the-password")).toEqual({ ok: false, reason: "refused" });
    expect(await b.auth.claims()).toBeNull();

    expect(await b.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).toEqual({ ok: true });
    const c = await b.auth.claims();
    expect(c).toEqual(expect.objectContaining({ principal: "store", org_id: org.orgId, store_id: org.storeA }));

    await b.auth.signOut();
    expect(await b.auth.claims()).toBeNull();
    expect((await b.auth.refresh()).ok).toBe(false);
  });
});

describe("E-01 d25 — on a store session, initials resolve among the people assigned to that Store (E-01-T11)", () => {
  it("E-01 d25 — a person assigned only to Store B resolves to nobody on Store A; JD resolves", async () => {
    const b = browser();
    expect((await b.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).ok).toBe(true);
    const jd = await actor_resolve(b.wax, { p_initials: "jd", p_terminal_id: org.terminalA });
    expect(jd).toEqual(expect.objectContaining({ user_id: org.people.jo!.id, display_name: "jo" }));
    const bb = await refusal(actor_resolve(b.wax, { p_initials: "BB", p_terminal_id: org.terminalA }));
    expect(bb.key).toBe("not_found");
    await b.auth.signOut();
  });

  it("E-01 d17 — re-resolution keeps an assigned person and drops one the Store does not hold", async () => {
    const b = browser();
    expect((await b.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).ok).toBe(true);
    expect(await reresolve(b.wax, org.terminalA, { user_id: org.people.jo!.id, display_name: "jo", role: "employee", initials: "JD" })).toBe("kept");
    expect(await reresolve(b.wax, org.terminalA, { user_id: org.people.bea!.id, display_name: "bea", role: "employee", initials: "BB" })).toBe("dropped");
    await b.auth.signOut();
  });
});

describe("E-01 d26 — a Manager's PIN authorizes at the pad; a wrong one names nobody (E-01-T12)", () => {
  it("E-01 d26 — a Manager's PIN authorises, with the staff session's actor (A-120)", async () => {
    const b = browser();
    expect((await b.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).ok).toBe(true);
    const m = await manager_authorize_pin(b.wax, { p_pin: "1234", p_terminal_id: org.terminalA, p_actor_user_id: org.people.jo!.id, p_actor_initials: "JD" });
    expect(m).toEqual(expect.objectContaining({ user_id: org.people.manager!.id, role: "manager" }));
    await b.auth.signOut();
  });
});

describe("E-01 d31 — the fifth refusal closes the Store's line across two terminals (E-01-T18, T20)", () => {
  it("E-01 d31 — five wrong PINs over two terminals close the line; the sixth is refused closed, with the reopening time", async () => {
    const one = browser();
    const two = browser();
    expect((await one.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).ok).toBe(true);
    expect((await two.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).ok).toBe(true);
    const { terminal_id: till2 } = await terminal_register(two.wax, { p_actor_initials: "JD", p_name: `Till 2 ${runId()}` });
    const terminals = [org.terminalA, till2, org.terminalA, till2, org.terminalA];
    for (const [i, t] of terminals.entries()) {
      const r = await refusal(manager_authorize_pin(i % 2 ? two.wax : one.wax, { p_pin: "0000", p_terminal_id: t, p_actor_user_id: null, p_actor_initials: null }));
      expect(r.key).toBe("pin_refused");
      expect(r.detail).toBeUndefined();
    }
    const closed = await refusal(manager_authorize_pin(two.wax, { p_pin: "1234", p_terminal_id: till2, p_actor_user_id: null, p_actor_initials: null }));
    expect(closed.key).toBe("pin_line_closed");
    expect(Number.isNaN(Date.parse(closed.detail ?? ""))).toBe(false);
    await one.auth.signOut();
    await two.auth.signOut();
  });
});

describe("E-01 d35 — a link lands on the accept page and its token_hash is verified there (E-01-T15)", () => {
  it("E-01 d35 — a live link opens an enrolment session (A-117), reaching nothing", async () => {
    const b = browser();
    expect(await b.auth.verifyLink(await linkHash(org.people.manager!.email), "magiclink")).toEqual({ ok: true });
    expect(await b.auth.claims()).toEqual(expect.objectContaining({ principal: "enrolment", user_id: org.people.manager!.id, org_id: null, store_id: null }));
    await b.auth.signOut("local");
  });
});

describe("E-01 d35 — a used link opens the dead-link page (E-01 step 11, E-01-T17)", () => {
  it("E-01 d35 — the same token verified twice is refused the second time, which the page reads as dead", async () => {
    const hash = await linkHash(org.people.manager!.email);
    const first = browser();
    expect((await first.auth.verifyLink(hash, "magiclink")).ok).toBe(true);
    await first.auth.signOut("local");
    const second = browser();
    const again = await second.auth.verifyLink(hash, "magiclink");
    expect(again.ok).toBe(false);
    expect(again).not.toEqual({ ok: false, reason: "unreachable" });
  });
});

describe("A-131 — an enrolment session exists only inside an issued link's window", () => {
  it("A-131 — outside the window the hook issues no token, which the port reports as no_principal", async () => {
    const b = browser();
    expect(await b.auth.verifyLink(await linkHash(org.people.closed!.email), "magiclink")).toEqual({ ok: false, reason: "no_principal" });
    expect(await b.auth.claims()).toBeNull();
  });
});

describe("E-01 d27 — Employees have no personal session (A-122: the hook issues no token)", () => {
  it("E-01 d27 — an Employee holding an Auth user (a demotion's) gets no session, reported as no_principal", async () => {
    const b = browser();
    expect(await b.auth.verifyLink(await linkHash(org.people.jo!.email), "magiclink")).toEqual({ ok: false, reason: "no_principal" });
  });
});

describe("A-117 — the server half of the confirmation: claims verified, the passkey listed under the service role, auth_user_link records it", () => {
  it("A-117 — after a passkey is registered on the enrolment session, confirmEnrolment with the real listing and service-role client sets passkey_enrolled_at", async () => {
    const s = local();
    process.env.NEXT_PUBLIC_SUPABASE_URL = s.url;
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = s.publishableKey;
    process.env.SUPABASE_SECRET_KEY = s.secretKey;
    const person = org.people.newcomer!;
    const enrolled = () => read<{ enrolled: boolean }>(`select passkey_enrolled_at is not null as enrolled from public.users where id = '${person.id}'`)[0]!.enrolled;
    expect(enrolled()).toBe(false);

    const link = await linkSession(person.email);
    expect(link.status, JSON.stringify(link.body)).toBe(200);
    const tokens = { access_token: link.body.access_token as string, refresh_token: link.body.refresh_token as string };
    // Registration only, on the link's session: the accept page confirms before it
    // signs out (accept-invite.tsx), and a sign-out would end this session.
    const page = await passkeyPage();
    try {
      const registered = await page.page.evaluate(async (t) => {
        const wx = (window as unknown as { wx: any }).wx; // eslint-disable-line @typescript-eslint/no-explicit-any
        const set = await wx.auth.setSession(t);
        if (set.error) return `setSession: ${set.error.message}`;
        const reg = await wx.auth.registerPasskey();
        // A-166: the page deletes by the id the registration answers (`data.id`).
        return reg.error ? `${reg.error.name}: ${reg.error.message}` : typeof reg.data?.id === "string" && reg.data.id.length > 0 ? null : "registration answered no data.id";
      }, tokens);
      expect(registered).toBeNull();
    } finally {
      await page.close();
    }

    // As the Server Action does: the enrolment session's claims, verified by Supabase Auth.
    const b = browser();
    expect((await b.supabase.auth.setSession(tokens)).error).toBeNull();
    const { data, error } = await b.supabase.auth.getClaims();
    expect(error).toBeNull();
    const claims = claimsFrom(data!.claims as unknown as Record<string, unknown>);
    expect(claims).toEqual(expect.objectContaining({ principal: "enrolment", user_id: person.id, sub: person.authId }));

    expect(await countPasskeys(person.authId)).toBeGreaterThan(0);
    // A-166 (4): a different expected sub is refused before anything is recorded.
    expect(await confirmEnrolment({ expectedSub: "00000000-0000-4000-8000-000000000000", claims, listPasskeys: countPasskeys, wax: serviceWaxClient() })).toEqual({ ok: false, reason: "not_enrolment" });
    expect(enrolled()).toBe(false);
    expect(await confirmEnrolment({ expectedSub: person.authId, claims, listPasskeys: countPasskeys, wax: serviceWaxClient() })).toEqual({ ok: true });
    expect(enrolled()).toBe(true);
  });
});
