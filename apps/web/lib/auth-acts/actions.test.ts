// The Server Actions behind every Auth act (A-91, A-114), as pure cores over
// injected ports: the definer function first, the Auth call only on its
// success, the write-back through auth_user_link, and never a link, a code, a
// password or an address in what they log (A-93).
import { describe, expect, it } from "vitest";
import { REFUSALS, RpcRefusal, user_deactivate, type WaxClient } from "@waxworks/contracts";
import { createFakeClient, type FakeClient } from "@waxworks/contracts/fake";
import { makeWorld, personal, personSession, recording, type World } from "@/test-support/world";
import { createFakeAuthAdmin, spyLog, type FakeAuthAdmin } from "@/test-support/fake-auth-admin";
import { addPerson, createOrganization, createStore, resendInvite, resetStoreAccount, sendReset, type ActionDeps } from "./actions";

const SERVICE = { principal: "service" as const, org_id: null, store_id: null, user_id: null, terminal_id: null };

function deps(wax: WaxClient, fake: FakeClient, auth: FakeAuthAdmin = createFakeAuthAdmin()) {
  const log = spyLog();
  const d: ActionDeps = { wax, service: fake.withSession(SERVICE), auth, log };
  return { d, auth, log };
}

const addManager = (w: World, over: Record<string, unknown> = {}) => ({
  ...personal(w.owner), p_display_name: "Nia New", p_initials: "nn", p_role: "manager" as const,
  p_email: "nia@wx.test", p_store_ids: [w.storeA], p_pin: "4321", ...over,
});

const leaks = (events: unknown[], ...secrets: string[]) => {
  const text = JSON.stringify(events);
  return secrets.filter((s) => text.includes(s));
};

describe("M-04 d29 as amended by M-04 d38, with M-04 d36 and A-91, A-114 — Add calls the definer function first; only on success the Auth invite; then auth_user_link (M-04-T13, T17)", () => {
  it("M-04 d29 — a Manager added: user_add, then the invite, then the write-back links the new Auth user", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await addPerson(d, addManager(w));
    expect(r).toEqual({ ok: true, user_id: expect.any(String), invite: "sent" });
    expect(auth.methods()).toEqual(["invite"]);
    expect(auth.calls[0]!.args).toEqual(["nia@wx.test"]);
    const nia = w.fake.inspect().users.find((u) => u.display_name === "Nia New")!;
    expect(nia.auth_user_id).toBe(auth.users.get("nia@wx.test"));
    expect(w.fake.inspect().log.some((l) => l.subject_id === nia.user_id && l.action === "auth_user_linked")).toBe(true);
  });

  it("A-91 — a refused function means no Auth call: a clash at Add reaches no invite", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await addPerson(d, addManager(w, { p_initials: "JD" }));
    expect(r).toEqual({ ok: false, refusal: { key: "initials_clash", detail: "Jo Doe" } });
    expect(auth.calls).toEqual([]);
  });

  it("M-04 d36 — an Employee is added with no invite and no Auth call", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await addPerson(d, addManager(w, { p_role: "employee", p_email: null, p_pin: null }));
    expect(r).toEqual({ ok: true, user_id: expect.any(String), invite: "none" });
    expect(auth.calls).toEqual([]);
  });

  it("M-04 d29 — email_required comes back as the refusal, with no Auth call", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await addPerson(d, addManager(w, { p_email: null }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.refusal.key).toBe("email_required");
    expect(auth.calls).toEqual([]);
  });
});

describe("A-91 — a function that commits and an Auth call that fails leaves a users row with no Auth user, visible and re-sendable; with A-93 — the action records the Auth error class only", () => {
  it("A-91 — the invite fails after user_add committed: the person exists unlinked, and the log holds the class and nothing else", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    auth.failing.invite = "smtp_unavailable";
    const { d, log } = deps(w.ownerClient, w.fake, auth);
    const r = await addPerson(d, addManager(w));
    expect(r).toEqual({ ok: true, user_id: expect.any(String), invite: "failed" });
    const nia = w.fake.inspect().users.find((u) => u.display_name === "Nia New")!;
    expect(nia.auth_user_id).toBeNull();
    expect(log.events).toEqual([{ act: "user_add", step: "auth", error_class: "smtp_unavailable" }]);
    expect(leaks(log.events, "nia@wx.test", "4321")).toEqual([]);
  });

  it("A-91 — Auth already holds the address: the person exists unlinked and the screen is told the email cannot be used", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    auth.hold("nia@wx.test", "elsewhere", "confirmed");
    const { d } = deps(w.ownerClient, w.fake, auth);
    const r = await addPerson(d, addManager(w));
    expect(r).toEqual({ ok: true, user_id: expect.any(String), invite: "unusable" });
  });
});

describe("A-114 with M-04 d38 and M-04 d44 — user_reset_request O: an Owner triggers a Manager's or Owner's reset link; refused for a deactivated person", () => {
  it("A-114 — Send reset: the function, then the re-enrolment link to the address it returns", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await sendReset(d, { ...personal(w.owner), p_user_id: w.people.MM });
    expect(r).toEqual({ ok: true, sent: true });
    expect(auth.calls).toEqual([{ method: "sendRecovery", args: ["mm@wx.test"] }]);
  });

  it("M-04 d44 — refused for a deactivated person (inactive): no Auth call", async () => {
    const w = await makeWorld();
    await user_deactivate(w.ownerClient, { ...personal(w.owner), p_manager_pin: null, p_user_id: w.people.MM });
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await sendReset(d, { ...personal(w.owner), p_user_id: w.people.MM });
    expect(r).toEqual({ ok: false, refusal: { key: "invalid_state", detail: "inactive" } });
    expect(auth.calls).toEqual([]);
  });

  it("A-114 — refused for an Employee (employee): no Auth call", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await sendReset(d, { ...personal(w.owner), p_user_id: w.people.JD });
    expect(r).toEqual({ ok: false, refusal: { key: "invalid_state", detail: "employee" } });
    expect(auth.calls).toEqual([]);
  });
});

describe("A-114 with M-04 d43 — user_invite_resend O: an Owner re-sends the invite to a Manager or Owner who has not yet enrolled; refused invalid_state / enrolled", () => {
  it("A-114 — Re-send invite to a never-linked Manager: the invite creates the Auth user and the write-back links it", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await resendInvite(d, { ...personal(w.owner), p_user_id: w.people.MM });
    expect(r).toEqual({ ok: true, invite: "sent" });
    expect(auth.methods()).toEqual(["invite"]);
    expect(w.fake.inspect().users.find((u) => u.user_id === w.people.MM)!.auth_user_id).toBe(auth.users.get("mm@wx.test"));
  });

  it("A-114 (sr-talbot's interim, 2026-11-29) — Auth already holds the address: Re-send answers unusable and sends nothing else — no re-enrolment link to whoever holds it", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    auth.hold("mm@wx.test", "already", "confirmed");
    const { d, log } = deps(w.ownerClient, w.fake, auth);
    const r = await resendInvite(d, { ...personal(w.owner), p_user_id: w.people.MM });
    expect(r).toEqual({ ok: true, invite: "unusable" });
    expect(auth.methods()).toEqual(["invite"]);
    expect(log.events).toEqual([{ act: "user_invite_resend", step: "auth", error_class: "email_exists" }]);
  });

  it("A-114 — a refused function (enrolled) makes no Auth call", async () => {
    const w = await makeWorld();
    const mm = w.fake.inspect().users.find((u) => u.user_id === w.people.MM)!;
    const service = w.fake.withSession(SERVICE);
    await service.rpc("auth_user_link", { p_kind: "user", p_row_id: mm.user_id, p_auth_user_id: "00000000-0000-4000-8000-000000000001", p_request_id: crypto.randomUUID() });
    await service.rpc("auth_user_link", { p_kind: "passkey", p_row_id: mm.user_id, p_auth_user_id: "00000000-0000-4000-8000-000000000001", p_request_id: crypto.randomUUID() });
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await resendInvite(d, { ...personal(w.owner), p_user_id: w.people.MM });
    expect(r).toEqual({ ok: false, refusal: { key: "invalid_state", detail: "enrolled" } });
    expect(auth.calls).toEqual([]);
  });
});

describe("O-01 d3 with conventions §5 What never reaches a definer function — Create Store: store_create (email only), then Auth create user with the typed password, then auth_user_link (O-01-T2, E-01-T21)", () => {
  it("O-01 d3 — the contract call holds no password; the Auth call does; the store account is linked", async () => {
    const w = await makeWorld();
    const rec = recording(w.ownerClient);
    const { d, auth, log } = deps(rec.client, w.fake);
    const r = await createStore(d, { ...personal(w.owner), p_manager_pin: null, p_trading_name: "Warm Wax", p_store_account_email: "c@wx.test", password: "s3cret-pass" });
    expect(r).toEqual({ ok: true, store: { store_id: expect.any(String), store_number: "1000003", position: 3, trading_name: "Warm Wax" }, account: "created" });
    const call = rec.calls.find((c) => c.fn === "store_create")!;
    expect(JSON.stringify(call.args)).not.toContain("s3cret-pass");
    expect(Object.keys(call.args)).not.toContain("password");
    expect(auth.calls).toEqual([{ method: "createUser", args: ["c@wx.test", "s3cret-pass"] }]);
    const store = w.fake.inspect().stores.find((s) => s.trading_name === "Warm Wax")!;
    expect(store.auth_user_id).toBe(auth.users.get("c@wx.test"));
    expect(log.events).toEqual([]);
  });

  it("O-01 d1 — a refused function (a Manager's Create Store) makes no Auth call", async () => {
    const w = await makeWorld();
    const mm = w.fake.withSession(personSession(w.org_id, w.people.MM, w.storeA));
    const { d, auth } = deps(mm, w.fake);
    const r = await createStore(d, { ...personal(w.people.MM), p_manager_pin: null, p_trading_name: "Warm Wax", p_store_account_email: "c@wx.test", password: "s3cret-pass" });
    expect(r).toEqual({ ok: false, refusal: { key: "role_refused", detail: "owner" } });
    expect(auth.calls).toEqual([]);
  });
});

describe("O-01 d14 as amended by O-01 d18, with O-01 d15 — an address held inside the Organization is refused first; Auth's refusal after store_create committed is reported; the reset on a Store with no account creates it (O-01-T13, T16)", () => {
  it("O-01 d18 — an address one of the Organization's people holds: refused invalid_input / p_store_account_email, no Store, no Auth call", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await createStore(d, { ...personal(w.owner), p_manager_pin: null, p_trading_name: "Warm Wax", p_store_account_email: "olive@wx.test", password: "s3cret-pass" });
    expect(r).toEqual({ ok: false, refusal: { key: "invalid_input", detail: "p_store_account_email" } });
    expect(auth.calls).toEqual([]);
    expect(w.fake.inspect().stores).toHaveLength(2);
  });

  it("O-01 d14 — Auth already holds the address: the Store exists with no store account, and the action says so", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    auth.hold("c@wx.test", "elsewhere", "confirmed");
    const { d, log } = deps(w.ownerClient, w.fake, auth);
    const r = await createStore(d, { ...personal(w.owner), p_manager_pin: null, p_trading_name: "Warm Wax", p_store_account_email: "c@wx.test", password: "s3cret-pass" });
    expect(r).toEqual({ ok: true, store: expect.objectContaining({ trading_name: "Warm Wax" }), account: "unusable" });
    expect(w.fake.inspect().stores.find((s) => s.trading_name === "Warm Wax")!.auth_user_id).toBeNull();
    expect(leaks(log.events, "s3cret-pass", "c@wx.test")).toEqual([]);
  });

  it("O-01 d15 — the reset on a Store with no linked account creates the Auth user and links it", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    const { d } = deps(w.ownerClient, w.fake, auth);
    const r = await resetStoreAccount(d, { ...personal(w.owner), p_manager_pin: null, p_store_id: w.storeA, password: "n3w-pass" });
    expect(r).toEqual({ ok: true, account: "created" });
    expect(auth.calls).toEqual([{ method: "createUser", args: ["a@wx.test", "n3w-pass"] }]);
    expect(w.fake.inspect().stores.find((s) => s.store_id === w.storeA)!.auth_user_id).toBe(auth.users.get("a@wx.test"));
  });
});

describe("O-01 d3 and O-01 d6 — a reset signs out every terminal of that Store at once: store_account_reset, then the password update and a sign-out of every session (O-01-T3)", () => {
  it("O-01 d3 — a linked store account: the function, the new password, then every session ends", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    const { d } = deps(w.ownerClient, w.fake, auth);
    await resetStoreAccount(d, { ...personal(w.owner), p_manager_pin: null, p_store_id: w.storeA, password: "first-pass" });
    const linked = w.fake.inspect().stores.find((s) => s.store_id === w.storeA)!.auth_user_id!;
    auth.calls.length = 0;
    const r = await resetStoreAccount(d, { ...personal(w.owner), p_manager_pin: null, p_store_id: w.storeA, password: "second-pass" });
    expect(r).toEqual({ ok: true, account: "reset" });
    expect(auth.calls).toEqual([
      { method: "setPassword", args: [linked, "second-pass"] },
      { method: "signOutEverywhere", args: ["a@wx.test", "second-pass"] },
    ]);
  });

  it("O-01 d1 — a refused function (a Manager) makes no Auth call, and the password reaches no log", async () => {
    const w = await makeWorld();
    const mm = w.fake.withSession(personSession(w.org_id, w.people.MM, w.storeA));
    const { d, auth, log } = deps(mm, w.fake);
    const r = await resetStoreAccount(d, { ...personal(w.people.MM), p_manager_pin: null, p_store_id: w.storeA, password: "n3w-pass" });
    expect(r).toEqual({ ok: false, refusal: { key: "role_refused", detail: "owner" } });
    expect(auth.calls).toEqual([]);
    expect(leaks(log.events, "n3w-pass")).toEqual([]);
  });

  it("A-93 — the password update failing is logged by class, never the password", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    const { d, log } = deps(w.ownerClient, w.fake, auth);
    await resetStoreAccount(d, { ...personal(w.owner), p_manager_pin: null, p_store_id: w.storeA, password: "first-pass" });
    auth.failing.setPassword = "weak_password";
    const r = await resetStoreAccount(d, { ...personal(w.owner), p_manager_pin: null, p_store_id: w.storeA, password: "x" });
    expect(r).toEqual({ ok: true, account: "failed" });
    expect(log.events).toEqual([{ act: "store_account_reset", step: "set_password", error_class: "weak_password" }]);
    expect(auth.methods()).not.toContain("signOutEverywhere");
  });
});

describe("O-01 d3 with A-168 (a) — the kill switch: the password changed but the sign-out failed is its own result, never 'could not be changed'", () => {
  it("O-01 d3 — setPassword succeeds, signOutEverywhere fails: not_signed_out, the class logged", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    const { d, log } = deps(w.ownerClient, w.fake, auth);
    await resetStoreAccount(d, { ...personal(w.owner), p_manager_pin: null, p_store_id: w.storeA, password: "first-pass" });
    auth.failing.signOutEverywhere = "over_request_rate_limit";
    const r = await resetStoreAccount(d, { ...personal(w.owner), p_manager_pin: null, p_store_id: w.storeA, password: "second-pass" });
    expect(r).toEqual({ ok: true, account: "not_signed_out" });
    expect(log.events).toEqual([{ act: "store_account_reset", step: "sign_out", error_class: "over_request_rate_limit" }]);
    expect(leaks(log.events, "second-pass", "a@wx.test")).toEqual([]);
  });
});

describe("A-169 (revised 2026-11-29) — a Server Action deletes only an Auth user it has just created and no row holds; after an invite nothing is deleted; a lost write-back is retried once", () => {
  const HELD = "00000000-0000-4000-8000-0000000000b1";
  /** MM already holds HELD, so a write-back of HELD to anyone else is refused auth_user_in_use. */
  async function heldWorld() {
    const w = await makeWorld();
    await w.fake.withSession(SERVICE).rpc("auth_user_link", { p_kind: "user", p_row_id: w.people.MM, p_auth_user_id: HELD, p_request_id: crypto.randomUUID() });
    return { w, auth: createFakeAuthAdmin() };
  }

  /** The service role, with auth_user_link failing with no refusal key: `before` throws first; `after` commits, then the answer is lost. */
  function flaky(service: WaxClient, failures: number, mode: "before" | "after") {
    let n = 0;
    const client: WaxClient = {
      rpc: async (fn, args) => {
        if (fn !== "auth_user_link" || ++n > failures) return service.rpc(fn, args);
        if (mode === "after") await service.rpc(fn, args);
        throw new TypeError("fetch failed");
      },
    };
    return { client, linkCalls: () => n };
  }

  it("A-169 (1) — Re-send on a linked, unenrolled row (row 22's main case): the invite returns the row's own Auth user, the write-back answers linked; sent, nothing deleted", async () => {
    const w = await makeWorld();
    const { d, auth, log } = deps(w.ownerClient, w.fake);
    expect(await resendInvite(d, { ...personal(w.owner), p_user_id: w.people.MM })).toEqual({ ok: true, invite: "sent" });
    const own = w.fake.inspect().users.find((u) => u.user_id === w.people.MM)!.auth_user_id;
    expect(own).not.toBeNull();
    const r = await resendInvite(d, { ...personal(w.owner), p_user_id: w.people.MM });
    expect(r).toEqual({ ok: true, invite: "sent" });
    expect(auth.methods()).toEqual(["invite", "invite"]);
    expect(auth.users.get("mm@wx.test")).toBe(own);
    expect(w.fake.inspect().users.find((u) => u.user_id === w.people.MM)!.auth_user_id).toBe(own);
    expect(log.events).toEqual([]);
  });

  it("A-169 (1) — Add of an address another row's person holds, unconfirmed: the invite returns their id, the write-back refuses auth_user_in_use; unusable, nothing deleted", async () => {
    const { w, auth } = await heldWorld();
    auth.hold("nia@wx.test", HELD, "unconfirmed");
    const { d, log } = deps(w.ownerClient, w.fake, auth);
    const r = await addPerson(d, addManager(w));
    expect(r).toEqual({ ok: true, user_id: expect.any(String), invite: "unusable" });
    expect(auth.methods()).toEqual(["invite"]);
    expect(auth.users.get("nia@wx.test")).toBe(HELD);
    expect(w.fake.inspect().users.find((u) => u.display_name === "Nia New")!.auth_user_id).toBeNull();
    expect(log.events).toEqual([{ act: "user_add", step: "link", error_class: "invalid_state/auth_user_in_use" }]);
    expect(leaks(log.events, "nia@wx.test", HELD)).toEqual([]);
  });

  it("A-169 (1) — Create Organization whose first Owner's address is a System Administrator's unconfirmed Auth user: unusable, nothing deleted", async () => {
    const SYS2 = "00000000-0000-4000-8000-0000000000ab";
    const fake = createFakeClient({
      session: { principal: "sysadmin", org_id: null, store_id: null, user_id: null, terminal_id: null, auth_uid: SYS2 },
      sysadmins: [{ auth_user_id: SYS2, name: "Sys Admin" }],
    });
    const auth = createFakeAuthAdmin();
    auth.hold("pat@wx.test", SYS2, "unconfirmed");
    const { d } = deps(fake, fake, auth);
    const r = await createOrganization(d, { p_actor_user_id: SYS2, p_name: "Spin City", p_owner_name: "Pat Owner", p_owner_email: "pat@wx.test" });
    expect(r).toEqual({ ok: true, org_id: expect.any(String), owner_user_id: expect.any(String), invite: "unusable" });
    expect(auth.methods()).toEqual(["invite"]);
    expect(auth.users.get("pat@wx.test")).toBe(SYS2);
  });

  /**
   * The service role, with auth_user_link's first answer replaced: a keyed
   * refusal (finding 56 — the id is freshly minted and no row holds it), or a
   * failure with no key followed by a keyed refusal on the retry.
   */
  function refusing(service: WaxClient, answers: ("no_key" | { key: string; detail: string })[]) {
    let n = 0;
    const client: WaxClient = {
      rpc: async (fn, args) => {
        if (fn !== "auth_user_link") return service.rpc(fn, args);
        const a = answers[n++];
        if (a === undefined) return service.rpc(fn, args);
        if (a === "no_key") throw new TypeError("fetch failed");
        throw new RpcRefusal(fn, REFUSALS.invalid_state, a.key, a.detail);
      },
    };
    return client;
  }
  const IN_USE = { key: "invalid_state", detail: "auth_user_in_use" };
  const createC = (w: World) => ({ ...personal(w.owner), p_manager_pin: null, p_trading_name: "Warm Wax", p_store_account_email: "c@wx.test", password: "s3cret-pass" });

  it("A-169 (2) — Create Store: the store account created, the first write-back refused; that new Auth user is deleted, the Store has no store account (failed)", async () => {
    const w = await makeWorld();
    const { d, auth, log } = deps(w.ownerClient, w.fake);
    const r = await createStore({ ...d, service: refusing(d.service, [IN_USE]) }, createC(w));
    expect(r).toEqual({ ok: true, store: expect.objectContaining({ trading_name: "Warm Wax" }), account: "failed" });
    const minted = (auth.calls.find((c) => c.method === "deleteUser")!.args[0]) as string;
    expect(minted).toMatch(/^00000000-0000-4000-9000-/); // the id createUser just minted
    expect(w.fake.inspect().users.some((u) => u.auth_user_id === minted)).toBe(false);
    expect(auth.methods()).toEqual(["createUser", "deleteUser"]);
    expect(w.fake.inspect().stores.find((s) => s.trading_name === "Warm Wax")!.auth_user_id).toBeNull();
    expect(log.events).toEqual([{ act: "store_create", step: "link", error_class: "invalid_state/auth_user_in_use" }]);
  });

  it("A-169 (2) — the reset on a Store with no store account: the same, failed", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const r = await resetStoreAccount({ ...d, service: refusing(d.service, [IN_USE]) }, { ...personal(w.owner), p_manager_pin: null, p_store_id: w.storeA, password: "n3w-pass" });
    expect(r).toEqual({ ok: true, account: "failed" });
    expect(auth.methods()).toEqual(["createUser", "deleteUser"]);
  });

  it("A-169 (2) with finding 58 — the deletion failing too is logged as its own step, and the account is an orphan: unconfirmed", async () => {
    const w = await makeWorld();
    const auth = createFakeAuthAdmin();
    auth.failing.deleteUser = "user_not_found";
    const { d, log } = deps(w.ownerClient, w.fake, auth);
    const r = await createStore({ ...d, service: refusing(d.service, [IN_USE]) }, createC(w));
    expect(r).toEqual({ ok: true, store: expect.objectContaining({ trading_name: "Warm Wax" }), account: "unconfirmed" });
    expect(log.events).toEqual([
      { act: "store_create", step: "link", error_class: "invalid_state/auth_user_in_use" },
      { act: "store_create", step: "cleanup", error_class: "user_not_found" },
    ]);
  });

  it("A-169 (3) — the write-back fails once with no refusal: retried, linked, sent", async () => {
    const w = await makeWorld();
    const { d, auth, log } = deps(w.ownerClient, w.fake);
    const f = flaky(d.service, 1, "before");
    const r = await addPerson({ ...d, service: f.client }, addManager(w));
    expect(r).toEqual({ ok: true, user_id: expect.any(String), invite: "sent" });
    expect(f.linkCalls()).toBe(2);
    expect(auth.methods()).toEqual(["invite"]);
    expect(w.fake.inspect().users.find((u) => u.display_name === "Nia New")!.auth_user_id).toBe(auth.users.get("nia@wx.test"));
    expect(log.events).toEqual([]);
  });

  it("A-169 (3) — the write-back fails twice with no refusal: nothing deleted, the class logged, failed", async () => {
    const w = await makeWorld();
    const { d, auth, log } = deps(w.ownerClient, w.fake);
    const f = flaky(d.service, 2, "before");
    const r = await addPerson({ ...d, service: f.client }, addManager(w));
    expect(r).toEqual({ ok: true, user_id: expect.any(String), invite: "failed" });
    expect(f.linkCalls()).toBe(2);
    expect(auth.methods()).toEqual(["invite"]);
    expect(log.events).toEqual([{ act: "user_add", step: "link", error_class: "rpc_failed" }]);
  });

  it("A-169 (3) with finding 58 — a store account whose write-back failed twice with no refusal is not deleted: unconfirmed, for the runbook", async () => {
    const w = await makeWorld();
    const { d, auth, log } = deps(w.ownerClient, w.fake);
    const f = flaky(d.service, 2, "before");
    const r = await createStore({ ...d, service: f.client }, createC(w));
    expect(r).toEqual({ ok: true, store: expect.objectContaining({ trading_name: "Warm Wax" }), account: "unconfirmed" });
    expect(auth.methods()).toEqual(["createUser"]);
    expect(log.events).toEqual([{ act: "store_create", step: "link", error_class: "rpc_failed" }]);
  });

  it("A-169 (3) as noted (#324) — a store account's retry refused with another key is failing again: nothing deleted, unconfirmed", async () => {
    const w = await makeWorld();
    const { d, auth, log } = deps(w.ownerClient, w.fake);
    const r = await createStore({ ...d, service: refusing(d.service, ["no_key", IN_USE]) }, createC(w));
    expect(r).toEqual({ ok: true, store: expect.objectContaining({ trading_name: "Warm Wax" }), account: "unconfirmed" });
    expect(auth.methods()).toEqual(["createUser"]);
    expect(log.events).toEqual([{ act: "store_create", step: "link", error_class: "invalid_state/auth_user_in_use" }]);
  });

  it("A-169 (3) — the write-back committed but its answer was lost: the retry answers linked; the invite is sent and nothing deleted", async () => {
    const w = await makeWorld();
    const { d, auth } = deps(w.ownerClient, w.fake);
    const f = flaky(d.service, 1, "after");
    const r = await addPerson({ ...d, service: f.client }, addManager(w));
    expect(r).toEqual({ ok: true, user_id: expect.any(String), invite: "sent" });
    expect(auth.methods()).toEqual(["invite"]);
    expect(w.fake.inspect().users.find((u) => u.display_name === "Nia New")!.auth_user_id).toBe(auth.users.get("nia@wx.test"));
  });

  it("A-169 (3) as noted (#324), finding 57 — a store account's write-back committed but its answer was lost: the retry's linked means created; nothing deleted, the failure logged", async () => {
    const w = await makeWorld();
    const { d, auth, log } = deps(w.ownerClient, w.fake);
    const f = flaky(d.service, 1, "after");
    const r = await createStore({ ...d, service: f.client }, createC(w));
    expect(r).toEqual({ ok: true, store: expect.objectContaining({ trading_name: "Warm Wax" }), account: "created" });
    expect(auth.methods()).toEqual(["createUser"]);
    expect(w.fake.inspect().stores.find((s) => s.trading_name === "Warm Wax")!.auth_user_id).toBe(auth.users.get("c@wx.test"));
    expect(log.events).toEqual([{ act: "store_create", step: "link", error_class: "rpc_failed" }]);
  });
});

describe("S-01 d2 with S-01 d5 and A-91 — Create Organization: organization_create, then the Auth invite, then auth_user_link (S-01-T2)", () => {

  const SYS = "00000000-0000-4000-8000-0000000000aa";
  const sysFake = () => createFakeClient({
    session: { principal: "sysadmin", org_id: null, store_id: null, user_id: null, terminal_id: null, auth_uid: SYS },
    sysadmins: [{ auth_user_id: SYS, name: "Sys Admin" }],
  });

  it("S-01 d2 — the Organization and its first Owner, invited and linked", async () => {
    const fake = sysFake();
    const { d, auth } = deps(fake, fake);
    const r = await createOrganization(d, { p_actor_user_id: SYS, p_name: "Spin City", p_owner_name: "Pat Owner", p_owner_email: "pat@wx.test" });
    expect(r).toEqual({ ok: true, org_id: expect.any(String), owner_user_id: expect.any(String), invite: "sent" });
    expect(auth.calls).toEqual([{ method: "invite", args: ["pat@wx.test"] }]);
    const pat = fake.inspect().users[0]!;
    expect(pat).toEqual(expect.objectContaining({ role: "owner", initials: null, store_ids: [], auth_user_id: auth.users.get("pat@wx.test") }));
  });

  it("S-01 d2 — a refused function (not a System Administrator) makes no Auth call", async () => {
    const fake = sysFake().withSession({ principal: "person", org_id: crypto.randomUUID(), store_id: null, user_id: crypto.randomUUID(), terminal_id: null });
    const { d, auth } = deps(fake, fake);
    const r = await createOrganization(d, { p_actor_user_id: SYS, p_name: "Spin City", p_owner_name: "Pat Owner", p_owner_email: "pat@wx.test" });
    expect(r).toEqual({ ok: false, refusal: { key: "role_refused", detail: "sysadmin" } });
    expect(auth.calls).toEqual([]);
  });

  it("S-01 d2 — the wrapper's own refusal of a blank name reads invalid_input, with no Auth call", async () => {
    const fake = sysFake();
    const { d, auth } = deps(fake, fake);
    const r = await createOrganization(d, { p_actor_user_id: SYS, p_name: "  ", p_owner_name: "Pat Owner", p_owner_email: "pat@wx.test" });
    expect(!r.ok && r.refusal.key).toBe("invalid_input");
    expect(auth.calls).toEqual([]);
  });
});

describe("E-01 d43 with E-01 d36 — on a personal session the Store an Owner creates becomes their pick (E-01-T25)", () => {
  it("E-01 d43 — the action's store_create moves the Owner's pick to the new Store", async () => {
    const w = await makeWorld();
    const owner = w.fake.withSession(personSession(w.org_id, w.owner, w.storeA));
    const { d } = deps(owner, w.fake);
    const r = await createStore(d, { ...personal(w.owner), p_manager_pin: null, p_trading_name: "Warm Wax", p_store_account_email: "c@wx.test", password: "pw-123456" });
    expect(r.ok).toBe(true);
    const created = r.ok ? r.store.store_id : "";
    expect(w.fake.inspect().users.find((u) => u.user_id === w.owner)!.selected_store_id).toBe(created);
  });
});
