import { describe, expect, it, vi } from "vitest";
import { auth_user_link } from "@waxworks/contracts";
import { makeWorld, recording } from "@/test-support/world";
import { claims } from "@/test-support/fake-auth";
import { confirmEnrolment } from "./confirm";

const AUTH_ID = "11111111-1111-4111-8111-111111111111";

async function setup() {
  const w = await makeWorld();
  const service = w.fake.withSession({ principal: "service", org_id: null, store_id: null, user_id: null, terminal_id: null });
  // The invitation created the person's Auth user and linked it (A-91, A-114).
  await auth_user_link(service, { p_kind: "user", p_row_id: w.people.MM, p_auth_user_id: AUTH_ID });
  return { w, service, rec: recording(service) };
}

describe("E-01 d37 with A-117 — the server confirms the new passkey with Supabase, and auth_user_link records the enrolment", () => {
  it("A-117 — auth_user_link is called only after Supabase lists the passkey", async () => {
    const { w, rec } = await setup();
    const order: string[] = [];
    const listPasskeys = vi.fn(async (id: string) => { order.push(`list:${id}`); return 1; });
    const result = await confirmEnrolment({
      expectedSub: AUTH_ID,
      claims: claims({ principal: "enrolment", user_id: w.people.MM, sub: AUTH_ID }),
      listPasskeys,
      wax: { rpc: async (fn, args) => { order.push(fn); return rec.client.rpc(fn, args); } },
    });
    expect(result).toEqual({ ok: true });
    expect(order).toEqual([`list:${AUTH_ID}`, "auth_user_link"]);
    expect(rec.calls[0]!.args).toEqual(expect.objectContaining({ p_kind: "passkey", p_row_id: w.people.MM, p_auth_user_id: AUTH_ID }));
    expect(w.fake.inspect().users.find((u) => u.user_id === w.people.MM)!.passkey_enrolled_at).not.toBeNull();
  });

  it("A-117 — with no passkey listed, nothing is recorded", async () => {
    const { w, rec } = await setup();
    const result = await confirmEnrolment({
      expectedSub: AUTH_ID,
      claims: claims({ principal: "enrolment", user_id: w.people.MM, sub: AUTH_ID }),
      listPasskeys: async () => 0,
      wax: rec.client,
    });
    expect(result).toEqual({ ok: false, reason: "no_passkey" });
    expect(rec.calls).toHaveLength(0);
  });

  it("A-117 — a session that is not an enrolment session confirms nothing", async () => {
    const { w, rec } = await setup();
    const listPasskeys = vi.fn(async () => 1);
    const result = await confirmEnrolment({ expectedSub: AUTH_ID, claims: claims({ principal: "person", org_id: w.org_id, user_id: w.people.MM, sub: AUTH_ID }), listPasskeys, wax: rec.client });
    expect(result).toEqual({ ok: false, reason: "not_enrolment" });
    expect(listPasskeys).not.toHaveBeenCalled();
    expect(rec.calls).toHaveLength(0);
  });

  it("A-117 — a refused write-back is reported, not swallowed", async () => {
    const { w, rec } = await setup();
    const result = await confirmEnrolment({
      expectedSub: AUTH_ID,
      claims: claims({ principal: "enrolment", user_id: w.people.JD, sub: AUTH_ID }),
      listPasskeys: async () => 1,
      wax: rec.client,
    });
    expect(result).toEqual({ ok: false, reason: "link_refused" });
  });
});

describe("A-166 — the confirm action refuses not_enrolment when the verified sub differs from the one the page sends", () => {
  it("A-166 (4) — an enrolment session whose sub is not the page's expected sub confirms nothing and records nothing", async () => {
    const { w, rec } = await setup();
    const listPasskeys = vi.fn(async () => 1);
    const result = await confirmEnrolment({
      expectedSub: "22222222-2222-4222-8222-222222222222",
      claims: claims({ principal: "enrolment", user_id: w.people.MM, sub: AUTH_ID }),
      listPasskeys,
      wax: rec.client,
    });
    expect(result).toEqual({ ok: false, reason: "not_enrolment" });
    expect(listPasskeys).not.toHaveBeenCalled();
    expect(rec.calls).toHaveLength(0);
    expect(w.fake.inspect().users.find((u) => u.user_id === w.people.MM)!.passkey_enrolled_at).toBeNull();
  });
});

describe("S-01 d13 with A-147 and A-143 — a System Administrator's invite opens the accept page as an enrolment session with no user_id; the write-back is not called", () => {
  it("A-143 — sysadmin claims: passkey confirmed, auth_user_link not called", async () => {
    const { rec } = await setup();
    const listPasskeys = vi.fn(async () => 1);
    const result = await confirmEnrolment({ expectedSub: AUTH_ID, claims: claims({ principal: "enrolment", user_id: null, sub: AUTH_ID }), listPasskeys, wax: rec.client });
    expect(result).toEqual({ ok: true });
    expect(listPasskeys).toHaveBeenCalledWith(AUTH_ID);
    expect(rec.calls).toHaveLength(0);
  });
});
