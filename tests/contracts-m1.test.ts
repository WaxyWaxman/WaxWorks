// The M1 contracts order (docs/build/orders/M1-contracts.md), rows 3 and 8–30:
// the Identity set's schemas and the in-memory fake's behaviour. Every refusal
// is asserted by its message key and the SQLSTATE conventions §5's table gives
// that key (row 30), never by human text.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as c from "../packages/contracts/src/index";
import { ContractError, REFUSALS, RpcRefusal, type RefusalKey, type WaxClient } from "../packages/contracts/src/client";
import { createFakeClient, type FakeClient, type FakeSession } from "../packages/contracts/src/fake";
import { createSupabaseWaxClient } from "../packages/contracts/src/supabase";

const SYSADMIN = "5a5a5a5a-0000-4000-8000-000000000001";
const T0 = new Date("2026-10-13T10:00:00.000Z");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const sysadminSession: FakeSession = { principal: "sysadmin", org_id: null, store_id: null, user_id: null, terminal_id: null, auth_uid: SYSADMIN };
const person = (org_id: string, user_id: string, store_id: string | null = null): FakeSession =>
  ({ principal: "person", org_id, store_id, user_id, terminal_id: null });
const storeSession = (org_id: string, store_id: string): FakeSession =>
  ({ principal: "store", org_id, store_id, user_id: null, terminal_id: null });

/** The error a call that must fail threw; a success fails the test. */
const failed = (call: Promise<unknown>): Promise<ContractError> =>
  call.then(() => { throw new Error("expected the call to fail, and it succeeded"); }, (e: unknown) => e as ContractError);

/** The refusal, by key, carrying the SQLSTATE the table assigns that key (row 30). */
async function refused(call: Promise<unknown>, key: RefusalKey): Promise<ContractError> {
  const err = await call.then(
    () => { throw new Error(`expected a ${key} refusal, and the call succeeded`); },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ContractError);
  const ce = err as ContractError;
  expect({ key: ce.key, code: ce.code }).toEqual({ key, code: REFUSALS[key] });
  expect(ce.request_id).toMatch(UUID);
  return ce;
}

/**
 * One Organization built through the write surface, as the seed is (A-101):
 * a System Administrator onboards it, its Owner creates two Stores on a
 * personal session, takes initials and a PIN and assigns themselves to A, adds
 * a Manager at A and an Employee at A and B, and two terminals register at A.
 */
async function world() {
  let now = T0;
  const clock = { advance: (minutes: number) => { now = new Date(now.getTime() + minutes * 60_000); } };
  const root = createFakeClient({ session: sysadminSession, sysadmins: [{ auth_user_id: SYSADMIN, name: "sr-talbot" }], now: () => now });
  const org = await c.organization_create(root, {
    p_actor_user_id: SYSADMIN, p_name: "Sonic Boom Records", p_owner_name: "M. Chen", p_owner_email: "m.chen@example.test",
  });
  const ownerId = org.owner_user_id;
  const owner = root.withSession(person(org.org_id, ownerId));
  const asOwner = { p_actor_user_id: ownerId, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null };
  const A = await c.store_create(owner, { ...asOwner, p_trading_name: "Home", p_store_account_email: "home@example.test" });
  const B = await c.store_create(owner, { ...asOwner, p_trading_name: "Plateau", p_store_account_email: "plateau@example.test" });
  await c.user_correct(owner, { ...asOwner, p_user_id: ownerId, p_initials: "MC" });
  await c.user_set_pin(owner, { ...asOwner, p_user_id: ownerId, p_pin: "1111" });
  await c.user_assign(owner, { ...asOwner, p_user_id: ownerId, p_store_id: A.store_id });
  const jm = await c.user_add(owner, {
    ...asOwner, p_display_name: "J. Mbeki", p_initials: "JM", p_role: "manager", p_email: "jm@example.test", p_store_ids: [A.store_id], p_pin: "2222",
  });
  const yn = await c.user_add(owner, {
    ...asOwner, p_display_name: "Y. Nakamura", p_initials: "YN", p_role: "employee", p_email: null, p_store_ids: [A.store_id, B.store_id], p_pin: null,
  });
  const storeA = root.withSession(storeSession(org.org_id, A.store_id));
  const storeB = root.withSession(storeSession(org.org_id, B.store_id));
  const t1 = await c.terminal_register(storeA, { p_actor_initials: "YN", p_name: "Till 1" });
  const t2 = await c.terminal_register(storeA, { p_actor_initials: "YN", p_name: "Till 2" });
  const tB = await c.terminal_register(storeB, { p_actor_initials: "YN", p_name: "Till 1" });
  /** Y. Nakamura's staff session on terminal t, with a Manager's PIN typed at the line. */
  const atA = (t: string, pin: string | null) => ({ p_actor_user_id: yn.user_id, p_actor_initials: "YN", p_terminal_id: t, p_manager_pin: pin });
  return { root, clock, org, ownerId, owner, asOwner, A, B, jm, yn, storeA, storeB, t1: t1.terminal_id, t2: t2.terminal_id, tB: tB.terminal_id, atA };
}

const serviceSession: FakeSession = { principal: "service", org_id: null, store_id: null, user_id: null, terminal_id: null };

/**
 * A person completing their invitation (A-117): the Server Action links the
 * Auth user to the users row, then records the passkey through auth_user_link.
 */
async function enrol(root: FakeClient, user_id: string, auth_user_id: string = crypto.randomUUID()) {
  const service = root.withSession(serviceSession);
  await c.auth_user_link(service, { p_kind: "user", p_row_id: user_id, p_auth_user_id: auth_user_id });
  await c.auth_user_link(service, { p_kind: "passkey", p_row_id: user_id, p_auth_user_id: auth_user_id });
  return auth_user_id;
}

/** No staff session open on the terminal: A-120's pair, null together. */
const noStaff = { p_actor_user_id: null, p_actor_initials: null };

const employee = (p_display_name: string, p_initials: string, stores: string[], p_email: string | null = null) =>
  ({ p_display_name, p_initials, p_role: "employee" as const, p_email, p_store_ids: stores, p_pin: null });

describe("A-108 — the wrapper mints the correlation id before it validates, for every call, and sends it only where A-94 requires an argument", () => {
  it("an invalid_input error carries a request_id", async () => {
    const err = await failed(c.actor_resolve(createFakeClient(), { p_initials: "", p_terminal_id: "not-a-uuid" } as never));
    expect(err).toMatchObject({ code: "invalid_input" });
    expect((err as ContractError).request_id).toMatch(UUID);
  });

  it("a stub's not_implemented carries one", async () => {
    const err = await failed(c.sale_open(createFakeClient(), {} as never));
    expect(err).toMatchObject({ code: "not_implemented" });
    expect((err as ContractError).request_id).toMatch(UUID);
  });

  it("a refusal carries the very id that was sent as p_request_id", async () => {
    const sent: Record<string, unknown>[] = [];
    const client: WaxClient = {
      async rpc(fn, args) { sent.push(args); throw new RpcRefusal(fn, "WX404", "not_found"); },
    };
    const err = await failed(c.actor_resolve(client, { p_initials: "YN", p_terminal_id: "00000000-0000-4000-8000-000000000009" }));
    expect(sent[0]!.p_request_id).toMatch(UUID);
    expect(err.request_id).toBe(sent[0]!.p_request_id);
    expect(err).toMatchObject({ key: "not_found", code: "WX404" });
  });

  it("a failure that is not a refusal still surfaces as a ContractError with the id", async () => {
    const client: WaxClient = { async rpc() { throw new TypeError("fetch failed"); } };
    const err = await failed(c.actor_resolve(client, { p_initials: "YN", p_terminal_id: "00000000-0000-4000-8000-000000000009" }));
    expect(err).toBeInstanceOf(ContractError);
    expect(err.request_id).toMatch(UUID);
  });
});

describe("A-94 — every write carries a request id: the fake stamps the one the wrapper sent on the log row it writes", () => {
  it("users.log carries the request id of the call that wrote it, and the principal", async () => {
    const w = await world();
    const log = w.root.inspect().log.filter((l) => l.subject_id === w.yn.user_id && l.action === "user_added");
    expect(log).toHaveLength(1);
    expect(log[0]!.request_id).toMatch(UUID);
    expect(log[0]!.principal).toBe("person");
  });
});

describe("E-01 d26 — on a store session a manager-only action is authorized by a four-digit PIN, unique among the Store's assigned Managers and Owners; a wrong PIN names nobody", () => {
  it("a wrong PIN on user_add refuses without a name", async () => {
    const w = await world();
    const err = await refused(c.user_add(w.storeA, { ...w.atA(w.t1, "4321"), ...employee("K. Park", "KP", [w.A.store_id]) }), "pin_refused");
    const said = JSON.stringify({ ...err, message: err.message });
    for (const name of ["Mbeki", "Chen", "Nakamura"]) expect(said).not.toContain(name);
    expect(err.detail).toBeUndefined();
  });

  it("the PIN of a Manager assigned to another Store is refused the same way", async () => {
    const w = await world();
    await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.B.store_id], p_pin: "3333" });
    await refused(c.user_add(w.storeA, { ...w.atA(w.t1, "3333"), ...employee("K. Park", "KP", [w.A.store_id]) }), "pin_refused");
  });

  it("the Store's Manager's PIN authorizes, and the PIN must be four digits", async () => {
    const w = await world();
    await expect(c.user_add(w.storeA, { ...w.atA(w.t1, "2222"), ...employee("K. Park", "KP", [w.A.store_id]) })).resolves.toMatchObject({ invite: false });
    await expect(c.user_add(w.storeA, { ...w.atA(w.t1, "22222"), ...employee("L. Park", "LP", [w.A.store_id]) })).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("both names are recorded: the acting Employee and the Manager whose PIN it was", async () => {
    const w = await world();
    const kp = await c.user_add(w.storeA, { ...w.atA(w.t1, "2222"), ...employee("K. Park", "KP", [w.A.store_id]) });
    const row = w.root.inspect().log.find((l) => l.subject_id === kp.user_id && l.action === "user_added")!;
    expect({ actor: row.actor_user_id, authorized_by: row.manager_user_id, terminal: row.terminal_id }).toEqual({ actor: w.yn.user_id, authorized_by: w.jm.user_id, terminal: w.t1 });
  });
});

describe("E-01 d31 — five wrong PINs within fifteen minutes, across the Store's terminals, close its manager-only line for fifteen minutes and raise a review flag", () => {
  const wrong = ["9001", "9002", "9003", "9004", "9005"];

  it("five refusals on two terminals close the line; a correct PIN is then refused with the reopening time; a personal session is unaffected", async () => {
    const w = await world();
    for (const [i, pin] of wrong.entries()) {
      await refused(c.user_add(w.storeA, { ...w.atA(i < 4 ? w.t1 : w.t2, pin), ...employee("K. Park", "KP", [w.A.store_id]) }), "pin_refused");
    }
    const closed = await refused(c.user_add(w.storeA, { ...w.atA(w.t2, "2222"), ...employee("K. Park", "KP", [w.A.store_id]) }), "pin_line_closed");
    expect(closed.detail).toBe(new Date(T0.getTime() + 15 * 60_000).toISOString());
    expect(JSON.stringify({ ...closed, message: closed.message })).not.toContain("Mbeki");

    // Counted per Store: Plateau's line is open.
    await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.B.store_id], p_pin: "3333" });
    const atB = { p_actor_user_id: w.yn.user_id, p_actor_initials: "YN", p_terminal_id: w.tB, p_manager_pin: "3333" };
    await expect(c.user_add(w.storeB, { ...atB, ...employee("L. Park", "LP", [w.B.store_id]) })).resolves.toBeTruthy();

    // A personal session carries no PIN and is never locked out by the counter.
    await expect(c.user_add(w.owner, { ...w.asOwner, ...employee("K. Park", "KP", [w.A.store_id]) })).resolves.toBeTruthy();

    const flags = w.root.inspect().flags.filter((f) => f.kind === "pin_line_closed");
    expect(flags).toHaveLength(1);
    // E-01 d39: the system's flag, no actor; its subject is the closure.
    expect(flags[0]).toMatchObject({ store_id: w.A.store_id, terminal_id: w.t2, actor_user_id: null, subject_type: "pin_line_closure", context: { refusals: 5 } });

    w.clock.advance(15);
    await expect(c.user_add(w.storeA, { ...w.atA(w.t1, "2222"), ...employee("M. Park", "MP", [w.A.store_id]) })).resolves.toBeTruthy();
  });

  it("each refusal is recorded with its Store, terminal, time and open staff session, never the digits", async () => {
    const w = await world();
    for (const pin of wrong.slice(0, 2)) {
      await refused(c.user_add(w.storeA, { ...w.atA(w.t1, pin), ...employee("K. Park", "KP", [w.A.store_id]) }), "pin_refused");
    }
    const records = w.root.inspect().pinRefusals;
    // request_id and principal: A-94's correlation, added by the review's finding 7.
    const row = { store_id: w.A.store_id, terminal_id: w.t1, at: T0.toISOString(), staff_user_id: w.yn.user_id, counted: true, closure_id: null, request_id: expect.stringMatching(UUID), principal: "store" };
    expect(records).toEqual([row, row]);
    // Ids are random hex and can contain any four digits, so they are struck
    // before looking for a PIN: what is left is every value the fake stored.
    const all = JSON.stringify(w.root.inspect()).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>");
    for (const pin of wrong) expect(all).not.toContain(pin);
  });
});

describe("E-01 d32 — the PIN pad checks a PIN by itself under decision 31's throttle", () => {
  it("manager_authorize_pin names the one holder at this Store, or refuses naming nobody", async () => {
    const w = await world();
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, ...noStaff })).resolves.toEqual({ user_id: w.jm.user_id, display_name: "J. Mbeki", role: "manager" });
    await refused(c.manager_authorize_pin(w.storeA, { p_pin: "4321", p_terminal_id: w.t1, ...noStaff }), "pin_refused");
  });

  it("three refusals at manager_authorize_pin and two at user_correct close the line", async () => {
    const w = await world();
    for (const pin of ["9001", "9002", "9003"]) await refused(c.manager_authorize_pin(w.storeA, { p_pin: pin, p_terminal_id: w.t1, ...noStaff }), "pin_refused");
    // Set PIN no longer runs at the till (M-04 d51); any other M function shares the throttle.
    for (const pin of ["9004", "9005"]) await refused(c.user_correct(w.storeA, { ...w.atA(w.t2, pin), p_user_id: w.yn.user_id, p_display_name: "Y. Nakamura-Ito" }), "pin_refused");
    await refused(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, ...noStaff }), "pin_line_closed");
  });

  it("the pad checks on a store session only", async () => {
    const w = await world();
    await refused(c.manager_authorize_pin(w.owner, { p_pin: "1111", p_terminal_id: w.t1, ...noStaff }), "role_refused");
  });
});

describe("E-01 d25 — initials resolve among the Users assigned to the Store in session", () => {
  it("initials held only at another Store do not resolve, at actor_resolve or at terminal_register", async () => {
    const w = await world();
    await c.user_add(w.owner, { ...w.asOwner, ...employee("E. Ouellet", "EO", [w.B.store_id]) });
    await refused(c.actor_resolve(w.storeA, { p_initials: "EO", p_terminal_id: w.t1 }), "not_found");
    await refused(c.terminal_register(w.storeA, { p_actor_initials: "EO", p_name: "Till 3" }), "not_found");
    await expect(c.actor_resolve(w.storeB, { p_initials: "EO", p_terminal_id: w.tB })).resolves.toMatchObject({ display_name: "E. Ouellet" });
  });

  it("a User assigned to both resolves at either, by name, and initials are normalised (M-04 d20)", async () => {
    const w = await world();
    await expect(c.actor_resolve(w.storeA, { p_initials: " yn", p_terminal_id: w.t1 })).resolves.toEqual({ user_id: w.yn.user_id, display_name: "Y. Nakamura", role: "employee" });
    await expect(c.actor_resolve(w.storeB, { p_initials: "YN", p_terminal_id: w.tB })).resolves.toMatchObject({ user_id: w.yn.user_id });
  });

  it("a terminal of another Store is refused (A-94)", async () => {
    const w = await world();
    await refused(c.actor_resolve(w.storeA, { p_initials: "YN", p_terminal_id: w.tB }), "terminal_mismatch");
  });
});

describe("E-01 d33 — a Manager or Owner signs in with a passkey and no password: no Identity input carries a password", () => {
  const identity = c.FUNCTIONS.filter((f) => f.domain === "identity");
  it.each(identity.map((f) => [f.name] as const))("%s has no password-named field", (name) => {
    const schema = (c as unknown as Record<string, { shape: Record<string, unknown> }>)[`${pascal(name)}Input`]!;
    expect(Object.keys(schema.shape).filter((k) => /pass(word)?|secret/i.test(k))).toEqual([]);
  });
});

describe("E-01 d36 — an Owner whose Organization has no Store lands with no Store picked; the Store they create becomes their pick", () => {
  it("session_select_store reports none, then the new one after store_create", async () => {
    const root = createFakeClient({ session: sysadminSession, sysadmins: [{ auth_user_id: SYSADMIN, name: "sr-talbot" }] });
    const org = await c.organization_create(root, { p_actor_user_id: SYSADMIN, p_name: "Spin City", p_owner_name: "A. Beaulieu", p_owner_email: "ab@example.test" });
    const owner = root.withSession(person(org.org_id, org.owner_user_id));
    const asOwner = { p_actor_user_id: org.owner_user_id, p_actor_initials: null, p_terminal_id: null };
    await expect(c.session_select_store(owner, { ...asOwner, p_store_id: null })).resolves.toEqual({ selected_store_id: null, stores: [] });
    const s = await c.store_create(owner, { ...asOwner, p_manager_pin: null, p_trading_name: "Spin City Main", p_store_account_email: "main@example.test" });
    await expect(c.session_select_store(owner, { ...asOwner, p_store_id: null })).resolves.toEqual({
      selected_store_id: s.store_id, stores: [{ store_id: s.store_id, trading_name: "Spin City Main" }],
    });
  });

  it("E-01 d27 — a Manager may pick only a Store they are assigned to; an Owner any", async () => {
    const w = await world();
    const jm = w.root.withSession(person(w.org.org_id, w.jm.user_id));
    const asJm = { p_actor_user_id: w.jm.user_id, p_actor_initials: null, p_terminal_id: null };
    await refused(c.session_select_store(jm, { ...asJm, p_store_id: w.B.store_id }), "role_refused");
    await expect(c.session_select_store(jm, { ...asJm, p_store_id: w.A.store_id })).resolves.toMatchObject({ selected_store_id: w.A.store_id });
    await expect(c.session_select_store(w.owner, { p_actor_user_id: w.ownerId, p_actor_initials: null, p_terminal_id: null, p_store_id: w.B.store_id })).resolves.toMatchObject({ selected_store_id: w.B.store_id });
  });
});

describe("M-04 d30 — a Manager administers Employees at their own Stores; anything touching a Manager or Owner is Owner-only, refused in the write path", () => {
  it("a Manager's user_add of a Manager is refused by role; an Owner's is accepted", async () => {
    const w = await world();
    const manager = { p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager" as const, p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "3333" };
    // On JM's personal session: a Manager's Add carries a PIN, which the till no longer takes (M-04 d51).
    const jmPerson = w.root.withSession(person(w.org.org_id, w.jm.user_id));
    const err = await refused(c.user_add(jmPerson, { p_actor_user_id: w.jm.user_id, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null, ...manager }), "role_refused");
    expect(err.detail).toBe("owner");
    await expect(c.user_add(w.owner, { ...w.asOwner, ...manager })).resolves.toMatchObject({ invite: true });
  });

  it("a Manager adds an Employee at their own Store, not at another", async () => {
    const w = await world();
    await expect(c.user_add(w.storeA, { ...w.atA(w.t1, "2222"), ...employee("K. Park", "KP", [w.A.store_id]) })).resolves.toBeTruthy();
    await refused(c.user_add(w.storeA, { ...w.atA(w.t1, "2222"), ...employee("L. Park", "LP", [w.B.store_id]) }), "role_refused");
  });

  it("a Manager's role change of anyone is refused by role", async () => {
    const w = await world();
    const err = await refused(c.user_change_role(w.storeA, { ...w.atA(w.t1, "2222"), p_user_id: w.yn.user_id, p_role: "manager", p_email: "yn@example.test", p_pin: null }), "role_refused");
    expect(err.detail).toBe("owner");
  });
});

describe("M-04 d37 — a Manager may deactivate, reactivate or correct an Employee who shares any one of their Stores; assignment stays at their own Stores", () => {
  it("Manager at A deactivates an Employee at A and B; cannot assign them elsewhere or deactivate one at B only", async () => {
    const w = await world();
    const C = await c.store_create(w.owner, { ...w.asOwner, p_trading_name: "Annex", p_store_account_email: "annex@example.test" });
    const eo = await c.user_add(w.owner, { ...w.asOwner, ...employee("E. Ouellet", "EO", [w.B.store_id]) });
    const asJm = w.atA(w.t1, "2222");
    await expect(c.user_correct(w.storeA, { ...asJm, p_user_id: w.yn.user_id, p_display_name: "Yuki Nakamura" })).resolves.toBeTruthy();
    await expect(c.user_deactivate(w.storeA, { ...{ ...asJm, p_actor_user_id: w.jm.user_id, p_actor_initials: "JM" }, p_user_id: w.yn.user_id })).resolves.toBeTruthy();
    await expect(c.user_reactivate(w.storeA, { ...{ ...asJm, p_actor_user_id: w.jm.user_id, p_actor_initials: "JM" }, p_user_id: w.yn.user_id, p_initials: null, p_pin: null })).resolves.toBeTruthy();
    await refused(c.user_assign(w.storeA, { ...asJm, p_user_id: w.yn.user_id, p_store_id: C.store_id }), "role_refused");
    await refused(c.user_unassign(w.storeA, { ...asJm, p_user_id: w.yn.user_id, p_store_id: w.B.store_id }), "role_refused");
    await refused(c.user_deactivate(w.storeA, { ...asJm, p_user_id: eo.user_id }), "role_refused");
  });
});

describe("M-04 d35 — every Manager and Owner who holds a Store holds a PIN", () => {
  it("M-04-T16's four refusals", async () => {
    const w = await world();
    // Add a Manager with no PIN.
    await refused(c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: null }), "pin_required");
    // Promote an Employee to Manager without one.
    await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id, p_role: "manager", p_email: "yn@example.test", p_pin: null }), "pin_required");
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id, p_role: "manager", p_email: "yn@example.test", p_pin: "4444" })).resolves.toEqual({ user_id: w.yn.user_id, invite: true, email: "yn@example.test" });
    // Clear a Manager's PIN.
    await refused(c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_pin: null }), "pin_required");
    // Assign an Owner with initials and no PIN; give the PIN, then assign.
    const ao = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: "AO", p_role: "owner", p_email: "ao@example.test", p_store_ids: [], p_pin: null });
    await refused(c.user_assign(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_store_id: w.A.store_id }), "pin_required");
    await c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_pin: "5555" });
    await expect(c.user_assign(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_store_id: w.A.store_id })).resolves.toBeTruthy();
  });
});

describe("M-04 d36 — an Employee's email is optional; M-04 d33 — a promotion into Manager or Owner sends the invite and needs an email", () => {
  it("Employee with and without email accepted, neither invited; promotion without email refused", async () => {
    const w = await world();
    const none = await c.user_add(w.owner, { ...w.asOwner, ...employee("K. Park", "KP", [w.A.store_id]) });
    const some = await c.user_add(w.owner, { ...w.asOwner, ...employee("L. Park", "LP", [w.A.store_id], "lp@example.test") });
    expect([none.invite, some.invite]).toEqual([false, false]);
    await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: none.user_id, p_role: "manager", p_email: null, p_pin: "4444" }), "email_required");
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: some.user_id, p_role: "manager", p_email: null, p_pin: "4444" })).resolves.toEqual({ user_id: some.user_id, invite: true, email: "lp@example.test" });
  });

  it("a Manager or Owner is added with an email or not at all", async () => {
    const w = await world();
    await refused(c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: null, p_store_ids: [w.A.store_id], p_pin: "3333" }), "email_required");
  });

  it("a person promoted back who has enrolled a passkey is not invited again (A-117: only while passkey_enrolled_at is null)", async () => {
    const w = await world();
    // Enrolled as a Manager: an Employee's row is never linked (A-87).
    await enrol(w.root, w.jm.user_id);
    await c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "employee", p_email: null, p_pin: null });
    // The demotion cleared the PIN (finding 2), so the promotion sets a new one.
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "manager", p_email: null, p_pin: "6666" })).resolves.toEqual({ user_id: w.jm.user_id, invite: false, email: null });
  });
});

describe("O-01 d2 and O-01 d3 — a new Store has a trading name and a store account whose password never reaches a definer function (A-91)", () => {
  it("neither store_create nor store_account_reset has a password field, and one supplied is refused as unknown", async () => {
    for (const s of [c.StoreCreateInput, c.StoreAccountResetInput]) {
      expect(Object.keys(s.shape).filter((k) => /pass/i.test(k))).toEqual([]);
    }
    const w = await world();
    await expect(c.store_create(w.owner, { ...w.asOwner, p_trading_name: "Annex", p_store_account_email: "annex@example.test", p_password: "hunter22" } as never))
      .rejects.toMatchObject({ code: "invalid_input" });
  });

  it("store_create mints a seven-digit Store ID and the next position; store_account_reset is Owner-only", async () => {
    const w = await world();
    expect(w.A.store_number).toMatch(/^\d{7}$/);
    expect([w.A.position, w.B.position]).toEqual([1, 2]);
    expect(w.B.store_number).not.toBe(w.A.store_number);
    // A-142: one global sequence from 1000001, carried as seven-digit text — the first
    // Store minted is 1000001 and every later one, in any Organization, is higher.
    expect(w.A.store_number).toBe("1000001");
    expect(Number(w.B.store_number)).toBeGreaterThan(Number(w.A.store_number));
    await expect(c.store_account_reset(w.owner, { ...w.asOwner, p_store_id: w.A.store_id })).resolves.toMatchObject({ store_id: w.A.store_id, store_account_email: "home@example.test" });
    await refused(c.store_account_reset(w.storeA, { ...w.atA(w.t1, "2222"), p_store_id: w.A.store_id }), "role_refused");
    await refused(c.store_create(w.storeA, { ...w.atA(w.t1, "2222"), p_trading_name: "Annex", p_store_account_email: "annex@example.test" }), "role_refused");
  });
});

describe("A-112 — store_create writes the new Store's settings rows itself, at the first shop's values", () => {
  it("a new Store reads back Alberta, CAD, March 31, 80mm and M-06 d45's five-minute lapse", async () => {
    const w = await world();
    const expected = { province: "AB", currency: "CAD", fiscal_year_end: "03-31", receipt_width: "80mm", session_lapse_minutes: 5 };
    expect(w.A.settings).toEqual(expected);
    expect(w.root.inspect().stores.find((s) => s.store_id === w.A.store_id)!.settings).toEqual(expected);
    expect(w.root.inspect().log.filter((l) => l.table === "settings_log" && l.subject_id === w.A.store_id).length).toBeGreaterThan(0);
  });
});

describe("A-155 — a Store's province is part of its address and may be null; the first shop's is AB", () => {
  it("store_create's output schema takes a null province, and the fake writes AB", async () => {
    const w = await world();
    expect(w.A.settings.province).toBe("AB");
    const parsed = c.StoreCreateOutput.parse({ ...w.A, settings: { ...w.A.settings, province: null } });
    expect(parsed.settings.province).toBeNull();
  });
});

describe("O-01 d16 — a Store's creation is logged on the Store and on the Organization, and the two agree", () => {
  it("store_create writes one store_created entry to each log, both naming the Owner and the Store", async () => {
    const w = await world();
    const log = w.root.inspect().log;
    const onStore = log.filter((l) => l.table === "stores.log" && l.subject_id === w.A.store_id && l.action === "store_created");
    const onOrg = log.filter((l) => l.table === "organizations.log" && l.subject_id === w.org.org_id && l.action === "store_created"
      && (l.after as { store_id: string }).store_id === w.A.store_id);
    expect(onStore).toHaveLength(1);
    expect(onOrg).toHaveLength(1);
    expect(onOrg[0]!.actor_user_id).toBe(w.ownerId);
    expect(onStore[0]!.actor_user_id).toBe(w.ownerId);
    expect(onOrg[0]!.after).toMatchObject({ trading_name: "Home", store_number: w.A.store_number, position: w.A.position });
    expect(onStore[0]!.after).toMatchObject({ trading_name: "Home", store_number: w.A.store_number, position: w.A.position });
  });
});

describe("E-01 d43 — on a personal session the Store an Owner creates becomes their pick, even when they already hold one", () => {
  it("an Owner holding Store A creates Store C and holds C; an Owner authorising Create Store by PIN on a store session keeps their own pick", async () => {
    const w = await world();
    const asOwner = { p_actor_user_id: w.ownerId, p_actor_initials: null, p_terminal_id: null };
    await expect(c.session_select_store(w.owner, { ...asOwner, p_store_id: w.A.store_id })).resolves.toMatchObject({ selected_store_id: w.A.store_id });
    const C = await c.store_create(w.owner, { ...w.asOwner, p_trading_name: "Annex", p_store_account_email: "annex@example.test" });
    await expect(c.session_select_store(w.owner, { ...asOwner, p_store_id: null })).resolves.toMatchObject({ selected_store_id: C.store_id });
    // On Store A's store session, by the Owner's PIN: nobody's personal pick moves (O-01-D-M1 row 23).
    await c.store_create(w.storeA, { ...w.atA(w.t1, "1111"), p_trading_name: "Kiosk", p_store_account_email: "kiosk@example.test" });
    expect(w.root.inspect().users.find((u) => u.user_id === w.ownerId)!.selected_store_id).toBe(C.store_id);
  });
});

describe("A-159, O-01 d17 — a System Administrator corrects the store account email of a Store with no store account, and of no other", () => {
  const sysCall = (w: Awaited<ReturnType<typeof world>>, store_id: string, email: string, client: FakeClient = w.root.withSession(sysadminSession)) =>
    c.store_account_email_set(client, { p_actor_user_id: SYSADMIN, p_store_id: store_id, p_store_account_email: email });

  it("an unlinked Store's email is corrected, logged before and after on the Store and the Organization; the Owner's reset then returns the new address (O-01 d15)", async () => {
    const w = await world();
    await expect(sysCall(w, w.A.store_id, "counter@example.test")).resolves.toEqual({ store_id: w.A.store_id, store_account_email: "counter@example.test" });
    const st = w.root.inspect();
    expect(st.stores.find((s) => s.store_id === w.A.store_id)!.store_account_email).toBe("counter@example.test");
    const onStore = st.log.filter((l) => l.table === "stores.log" && l.subject_id === w.A.store_id && l.action === "store_account_email_set");
    const onOrg = st.log.filter((l) => l.table === "organizations.log" && l.subject_id === w.org.org_id && l.action === "store_account_email_set");
    expect(onStore).toHaveLength(1);
    expect(onOrg).toHaveLength(1);
    expect(onStore[0]).toMatchObject({ actor_user_id: SYSADMIN, principal: "sysadmin", before: { store_account_email: "home@example.test" }, after: { store_account_email: "counter@example.test" } });
    expect(onOrg[0]).toMatchObject({ actor_user_id: SYSADMIN, after: { store_id: w.A.store_id, store_account_email: "counter@example.test" } });
    // O-01 d15: no account linked, so the reset accepts and hands the Server Action the corrected address.
    await expect(c.store_account_reset(w.owner, { ...w.asOwner, p_store_id: w.A.store_id }))
      .resolves.toEqual({ store_id: w.A.store_id, store_account_email: "counter@example.test", auth_user_id: null });
  });

  it("refused invalid_state / linked once the Store has a store account, and nothing is written", async () => {
    const w = await world();
    await c.auth_user_link(w.root.withSession(serviceSession), { p_kind: "store", p_row_id: w.A.store_id, p_auth_user_id: crypto.randomUUID() });
    const before = w.root.inspect().log.length;
    const err = await refused(sysCall(w, w.A.store_id, "counter@example.test"), "invalid_state");
    expect(err.detail).toBe("linked");
    expect(w.root.inspect().stores.find((s) => s.store_id === w.A.store_id)!.store_account_email).toBe("home@example.test");
    expect(w.root.inspect().log.length).toBe(before);
  });

  it("a Store that does not exist is not_found; a malformed email is refused by the wrapper", async () => {
    const w = await world();
    await refused(sysCall(w, crypto.randomUUID(), "counter@example.test"), "not_found");
    await expect(sysCall(w, w.A.store_id, "not-an-email")).rejects.toBeInstanceOf(ContractError);
    expect(w.root.inspect().stores.find((s) => s.store_id === w.A.store_id)!.store_account_email).toBe("home@example.test");
  });

  it("A-90 — only a System Administrator: an Owner, a store session and a service session are refused; the actor must be the signed-in System Administrator", async () => {
    const w = await world();
    await refused(sysCall(w, w.A.store_id, "counter@example.test", w.owner), "role_refused");
    await refused(sysCall(w, w.A.store_id, "counter@example.test", w.storeA), "role_refused");
    await refused(sysCall(w, w.A.store_id, "counter@example.test", w.root.withSession(serviceSession)), "role_refused");
    await refused(c.store_account_email_set(w.root.withSession(sysadminSession), { p_actor_user_id: "5a5a5a5a-0000-4000-8000-000000000002", p_store_id: w.A.store_id, p_store_account_email: "counter@example.test" }), "actor_mismatch");
    expect(w.root.inspect().stores.find((s) => s.store_id === w.A.store_id)!.store_account_email).toBe("home@example.test");
  });
});

describe("O-01 d18 — a store account email already held inside the Organization is refused before anything is written, at creation and at the correction", () => {
  it("store_create refuses the Owner's own email in other case, a deactivated Manager's, and another Store's; nothing is written and no position is used", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    const before = w.root.inspect();
    for (const email of ["M.Chen@Example.TEST", "jm@example.test", "PLATEAU@example.test"]) {
      const err = await refused(c.store_create(w.owner, { ...w.asOwner, p_trading_name: "Annex", p_store_account_email: email }), "invalid_input");
      expect(err.detail, email).toBe("p_store_account_email");
    }
    const after = w.root.inspect();
    expect(after.stores).toHaveLength(before.stores.length);
    expect(after.log).toHaveLength(before.log.length);
    // A-142: the next Store takes the position the refused attempts would have had.
    const C = await c.store_create(w.owner, { ...w.asOwner, p_trading_name: "Annex", p_store_account_email: "annex@example.test" });
    expect(C.position).toBe(3);
  });

  it("A-86 — an address held only in another Organization is not this check's: store_create accepts it, and Auth refuses it later (O-01 d14)", async () => {
    const w = await world();
    await c.organization_create(w.root.withSession(sysadminSession), { p_actor_user_id: SYSADMIN, p_name: "Elsewhere", p_owner_name: "R. Diaz", p_owner_email: "rd@example.test" });
    await expect(c.store_create(w.owner, { ...w.asOwner, p_trading_name: "Annex", p_store_account_email: "rd@example.test" }))
      .resolves.toMatchObject({ position: 3 });
  });

  it("the System Administrator's correction refuses the Owner's email and another Store's, writing nothing; its own current address in other case is not refused on that ground", async () => {
    const w = await world();
    const sys = w.root.withSession(sysadminSession);
    const fix = (email: string) => c.store_account_email_set(sys, { p_actor_user_id: SYSADMIN, p_store_id: w.A.store_id, p_store_account_email: email });
    const before = w.root.inspect().log.length;
    for (const email of ["m.chen@example.test", "Plateau@Example.test"]) {
      const err = await refused(fix(email), "invalid_input");
      expect(err.detail, email).toBe("p_store_account_email");
    }
    expect(w.root.inspect().log.length).toBe(before);
    expect(w.root.inspect().stores.find((s) => s.store_id === w.A.store_id)!.store_account_email).toBe("home@example.test");
    await expect(fix("HOME@example.test")).resolves.toEqual({ store_id: w.A.store_id, store_account_email: "HOME@example.test" });
  });
});

describe("M-04 d26 — the floor is the Organization's: at least one active Owner, always", () => {
  it("M-04-T8 and M-04-T9: the last active Owner can neither be deactivated nor demoted, by anyone including themselves", async () => {
    const w = await world();
    await refused(c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.ownerId }), "owner_floor");
    await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.ownerId, p_role: "manager", p_email: null, p_pin: null }), "owner_floor");
    // A Store's only Manager is not protected (no per-Store floor).
    await expect(c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id })).resolves.toBeTruthy();
    // With a second Owner, stepping down is allowed.
    await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: null, p_role: "owner", p_email: "ao@example.test", p_store_ids: [], p_pin: null });
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.ownerId, p_role: "manager", p_email: null, p_pin: null })).resolves.toBeTruthy();
  });
});

describe("M-04 d32 — a PIN clash at assignment or Set PIN is refused without naming the holder; an initials clash still names them (M-04 d27)", () => {
  it("PIN clash: no name; initials clash: the holder's name", async () => {
    const w = await world();
    const km = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.B.store_id], p_pin: "2222" });
    const assign = await refused(c.user_assign(w.owner, { ...w.asOwner, p_user_id: km.user_id, p_store_id: w.A.store_id }), "pin_clash");
    expect(assign.detail).toBeUndefined();
    const setPin = await refused(c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_pin: "1111" }), "pin_clash");
    for (const e of [assign, setPin]) {
      const said = JSON.stringify({ ...e, message: e.message });
      for (const name of ["Mbeki", "Chen", "Moreau"]) expect(said).not.toContain(name);
    }
    // Every refused PIN clash at Set PIN or Assign is logged — actor, Store, time, no digits.
    const logged = w.root.inspect().log.filter((l) => l.action === "pin_clash_refused");
    expect(logged).toHaveLength(2);

    await c.user_add(w.owner, { ...w.asOwner, ...employee("E. Okafor", "EO", [w.A.store_id]) });
    const eo = await c.user_add(w.owner, { ...w.asOwner, ...employee("E. Ouellet", "EO", [w.B.store_id]) });
    const initials = await refused(c.user_assign(w.owner, { ...w.asOwner, p_user_id: eo.user_id, p_store_id: w.A.store_id }), "initials_clash");
    expect(initials.detail).toBe("E. Okafor");
  });
});

describe("M-04 d34 — a User may hold no initials while they hold no Store; assignment requires them (and a PIN, M-04 d35)", () => {
  it("organization_create takes no initials; user_assign refuses an Owner with none, then with no PIN", async () => {
    expect("p_initials" in c.OrganizationCreateInput.shape).toBe(false);
    const w = await world();
    const ao = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: null, p_role: "owner", p_email: "ao@example.test", p_store_ids: [], p_pin: null });
    await refused(c.user_assign(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_store_id: w.A.store_id }), "initials_required");
    await c.user_correct(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_initials: "AO" });
    await refused(c.user_assign(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_store_id: w.A.store_id }), "pin_required");
  });
});

describe("M-04 d38 — a lost passkey is re-enrolled by an Owner (user_reset_request); an Owner re-sends an invite (user_invite_resend, A-114)", () => {
  it("a Manager's call of either is refused by role; user_invite_resend refuses a person already enrolled", async () => {
    const w = await world();
    await refused(c.user_reset_request(w.storeA, { ...w.atA(w.t1, "2222"), p_user_id: w.jm.user_id }), "role_refused");
    await refused(c.user_invite_resend(w.storeA, { ...w.atA(w.t1, "2222"), p_user_id: w.jm.user_id }), "role_refused");
    await expect(c.user_invite_resend(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id })).resolves.toEqual({ user_id: w.jm.user_id, email: "jm@example.test" });
    await enrol(w.root, w.jm.user_id);
    await refused(c.user_invite_resend(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id }), "invalid_state");
    await expect(c.user_reset_request(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id })).resolves.toEqual({ user_id: w.jm.user_id, email: "jm@example.test" });
    // Logged as sent, never the link (M-04 d29, A-93).
    const sent = w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id && /link_sent|invite_sent/.test(l.action));
    expect(sent.length).toBeGreaterThan(0);
  });
});

describe("S-01 d2 and S-01 d5 — onboarding takes the Organization's name and its first Owner's name and email, and nothing else", () => {
  it("the input schema is exactly that, and initials are refused as unknown keys", async () => {
    expect(Object.keys(c.OrganizationCreateInput.shape).sort()).toEqual(["p_actor_user_id", "p_name", "p_owner_email", "p_owner_name"]);
    const root = createFakeClient({ session: sysadminSession, sysadmins: [{ auth_user_id: SYSADMIN, name: "sr-talbot" }] });
    await expect(c.organization_create(root, { p_actor_user_id: SYSADMIN, p_name: "X", p_owner_name: "Y", p_owner_email: "y@example.test", p_initials: "YY" } as never))
      .rejects.toMatchObject({ code: "invalid_input" });
    const org = await c.organization_create(root, { p_actor_user_id: SYSADMIN, p_name: "X", p_owner_name: "Y", p_owner_email: "y@example.test" });
    expect(root.inspect().users.find((u) => u.user_id === org.owner_user_id)).toMatchObject({ role: "owner", initials: null, store_ids: [], active: true });
  });
});

describe("S-01 d3 — recovery restores an Owner, and A-90 refuses owner_recover while an active Owner exists", () => {
  it("owner_recover is refused while an active Owner exists; owner_reset_request reaches the Owner and is logged on the Organization", async () => {
    const w = await world();
    const sys = w.root.withSession(sysadminSession);
    await refused(c.owner_recover(sys, { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: null, p_owner_name: "N. Owner", p_owner_email: "n@example.test", p_replace_user_id: null }), "invalid_state");
    await expect(c.owner_reset_request(sys, { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: w.ownerId })).resolves.toEqual({ user_id: w.ownerId, email: "m.chen@example.test" });
    const orgLog = w.root.inspect().log.filter((l) => l.table === "organizations.log" && l.subject_id === w.org.org_id);
    expect(orgLog.map((l) => l.actor_user_id)).toContain(SYSADMIN);
  });

  it("S-01 d8 — owner_reset_request to a deactivated Owner is refused inactive, nothing logged; accepted once reactivated", async () => {
    const w = await world();
    const sys = w.root.withSession(sysadminSession);
    const ao = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: null, p_role: "owner", p_email: "ao@example.test", p_store_ids: [], p_pin: null });
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: ao.user_id });
    const before = w.root.inspect().log.length;
    const err = await refused(c.owner_reset_request(sys, { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: ao.user_id }), "invalid_state");
    expect(err.detail).toBe("inactive");
    expect(w.root.inspect().log.length).toBe(before);
    // The Organization still has an active Owner, so the remedy is inside (S-01 d8): reactivated from inside, the reset then sends.
    await c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_initials: null, p_pin: null });
    await expect(c.owner_reset_request(sys, { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: ao.user_id })).resolves.toEqual({ user_id: ao.user_id, email: "ao@example.test" });
  });
  // S-01 d9 (a reactivation by owner_recover logs on the person too): the Owner floor (M-04 d26)
  // leaves no path through the API to an Organization with no active Owner, so it is asserted
  // below through A-146's replacement, the one path that reaches a reactivation here.
});

describe("S-01 d11, A-146 — owner_recover replaces an active, unreachable Owner in one act; the plain call is still refused while an Owner exists", () => {
  const recover = (w: Awaited<ReturnType<typeof world>>, args: Partial<Parameters<typeof c.owner_recover>[1]>) =>
    c.owner_recover(w.root.withSession(sysadminSession), {
      p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: null, p_owner_name: null, p_owner_email: null, p_replace_user_id: null, ...args,
    });

  it("naming the only Owner deactivates them and invites a new Owner; both logs carry both acts, and invite_sent lands on the person (S-01 d14)", async () => {
    const w = await world();
    const before = w.root.inspect().log.length;
    const r = await recover(w, { p_owner_name: "N. Owner", p_owner_email: "n@example.test", p_replace_user_id: w.ownerId });
    expect(r).toMatchObject({ invite: true, email: "n@example.test" });
    const users = w.root.inspect().users;
    expect(users.find((u) => u.user_id === w.ownerId)!.active).toBe(false);
    expect(users.find((u) => u.user_id === r.user_id)).toMatchObject({ role: "owner", active: true, store_ids: [] });
    expect(users.filter((u) => u.org_id === w.org.org_id && u.role === "owner" && u.active)).toHaveLength(1);
    const added = w.root.inspect().log.slice(before);
    expect(added.map((l) => [l.table, l.subject_id === w.ownerId ? "old" : l.subject_id === r.user_id ? "new" : l.subject_id === w.org.org_id ? "org" : "?", l.action])).toEqual([
      ["users.log", "old", "deactivated"],
      ["organizations.log", "org", "owner_replaced"],
      ["organizations.log", "org", "owner_invited"],
      ["users.log", "new", "invite_sent"],
    ]);
    expect(added.every((l) => l.actor_user_id === SYSADMIN)).toBe(true);
    expect(added[1]).toMatchObject({ before: { user_id: w.ownerId }, after: { user_id: r.user_id } });
  });

  it("the refusals: an already-deactivated Owner is `inactive`; a Manager is not found; the person restored cannot be the one replaced; nothing is written", async () => {
    const w = await world();
    const ao = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: null, p_role: "owner", p_email: "ao@example.test", p_store_ids: [], p_pin: null });
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: ao.user_id });
    const bo = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "B. Osei", p_initials: null, p_role: "owner", p_email: "bo@example.test", p_store_ids: [], p_pin: null });
    const before = w.root.inspect().log.length;
    expect((await refused(recover(w, { p_owner_name: "N. Owner", p_owner_email: "n@example.test", p_replace_user_id: ao.user_id }), "invalid_state")).detail).toBe("inactive");
    await refused(recover(w, { p_owner_name: "N. Owner", p_owner_email: "n@example.test", p_replace_user_id: w.jm.user_id }), "not_found");
    const same = await failed(recover(w, { p_user_id: w.ownerId, p_replace_user_id: w.ownerId }));
    expect(same.code).toBe("invalid_input");
    // S-01 d15: the "new" Owner may not be invited at the replaced Owner's own address, in any case.
    expect((await refused(recover(w, { p_owner_name: "M. Chen", p_owner_email: "M.CHEN@example.test", p_replace_user_id: w.ownerId }), "invalid_input")).detail).toBe("p_owner_email");
    // Restoring someone already active (reachable only with a replacement) — M-04 d47's key.
    expect((await refused(recover(w, { p_user_id: bo.user_id, p_replace_user_id: w.ownerId }), "invalid_state")).detail).toBe("active");
    expect(w.root.inspect().log.length).toBe(before);
    expect(w.root.inspect().users.find((u) => u.user_id === w.ownerId)!.active).toBe(true);
  });
});

describe("conventions §5 — owner_recover's argument shapes: the wrapper, the fake and the database refuse the same ones (S-01 D M1 pass-3 findings 37, 39)", () => {
  it("the wrapper refuses a person given with a stray name or email, as it refuses a new Owner missing either", async () => {
    const w = await world();
    const sys = w.root.withSession(sysadminSession);
    const base = { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_replace_user_id: null };
    for (const args of [
      { p_user_id: w.ownerId, p_owner_name: "Stray", p_owner_email: null },
      { p_user_id: w.ownerId, p_owner_name: null, p_owner_email: "stray@example.test" },
      { p_user_id: w.ownerId, p_owner_name: "Stray", p_owner_email: "stray@example.test" },
      { p_user_id: null, p_owner_name: "N. Owner", p_owner_email: null },
      { p_user_id: null, p_owner_name: null, p_owner_email: "n@example.test" },
      { p_user_id: null, p_owner_name: null, p_owner_email: null },
    ]) {
      expect((await failed(c.owner_recover(sys, { ...base, ...args }))).code).toBe("invalid_input");
    }
  });

  it("a raw rpc reaching the fake is refused as the database refuses it, before the Organization is read", async () => {
    const w = await world();
    const sys = w.root.withSession(sysadminSession);
    const unknownOrg = crypto.randomUUID();
    const before = w.root.inspect().log.length;
    for (const [args, expected] of [
      [{ p_user_id: w.ownerId, p_owner_name: "Stray", p_owner_email: null }, { key: "invalid_input", detail: "p_user_id" }],
      [{ p_user_id: w.ownerId, p_owner_name: null, p_owner_email: "stray@example.test" }, { key: "invalid_input", detail: "p_user_id" }],
      [{ p_user_id: null, p_owner_name: null, p_owner_email: null }, { key: "invalid_input", detail: "p_user_id" }],
      [{ p_user_id: null, p_owner_name: "N. Owner", p_owner_email: null }, { key: "email_required" }],
      [{ p_user_id: null, p_owner_name: "N. Owner", p_owner_email: "   " }, { key: "email_required" }],
      [{ p_user_id: null, p_owner_name: null, p_owner_email: "n@example.test" }, { key: "invalid_input", detail: "p_owner_name" }],
      [{ p_user_id: null, p_owner_name: "  ", p_owner_email: "n@example.test" }, { key: "invalid_input", detail: "p_owner_name" }],
    ] as const) {
      const e = await sys.rpc("owner_recover", { p_actor_user_id: SYSADMIN, p_org_id: unknownOrg, p_replace_user_id: null, ...args, p_request_id: crypto.randomUUID() })
        .then(() => null, (x: unknown) => x as RpcRefusal);
      expect(e).toMatchObject({ ...expected, code: REFUSALS[expected.key] });
    }
    // The same id in both places is refused before the Organization is read too (finding 22a).
    const same = await sys.rpc("owner_recover", { p_actor_user_id: SYSADMIN, p_org_id: unknownOrg, p_user_id: w.ownerId, p_owner_name: null, p_owner_email: null, p_replace_user_id: w.ownerId, p_request_id: crypto.randomUUID() })
      .then(() => null, (x: unknown) => x as RpcRefusal);
    expect(same).toMatchObject({ key: "invalid_input", detail: "p_replace_user_id" });
    expect(w.root.inspect().log.length).toBe(before);
  });
});

describe("S-01 d10, M-04 d63 — an Owner reactivated by owner_recover keeps their Stores; clashing initials or a clashing PIN are cleared, nothing else is touched", () => {
  it("initials and a PIN taken by colleagues meanwhile are cleared; the colleagues keep theirs; the reactivation is logged on the person (S-01 d9) with what changed; Assign then wants initials", async () => {
    const w = await world();
    // An Owner holding Store A with initials and a PIN, deactivated from inside.
    const ao = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: "AO", p_role: "owner", p_email: "ao@example.test", p_store_ids: [w.A.store_id], p_pin: "3333" });
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: ao.user_id });
    // Meanwhile a new hire takes AO at A, and the Manager at A is given the PIN 3333.
    const hire = await c.user_add(w.owner, { ...w.asOwner, ...employee("A. Olsen", "AO", [w.A.store_id]) });
    await c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_pin: "3333" });
    const sys = w.root.withSession(sysadminSession);
    const before = w.root.inspect().log.length;
    const r = await c.owner_recover(sys, { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: ao.user_id, p_owner_name: null, p_owner_email: null, p_replace_user_id: w.ownerId });
    expect(r).toEqual({ user_id: ao.user_id, invite: true, email: "ao@example.test" });
    const users = w.root.inspect().users;
    expect(users.find((u) => u.user_id === ao.user_id)).toMatchObject({ active: true, initials: null, store_ids: [w.A.store_id] });
    expect(users.find((u) => u.user_id === hire.user_id)).toMatchObject({ active: true, initials: "AO" });
    const reactivated = w.root.inspect().log.slice(before).find((l) => l.table === "users.log" && l.subject_id === ao.user_id && l.action === "reactivated");
    expect(reactivated).toMatchObject({ actor_user_id: SYSADMIN, before: { active: false, initials: "AO", pin_held: true }, after: { active: true, initials: null, pin_held: false } });
    // The Manager still holds 3333: on the store session at A it authorizes as J. Mbeki.
    await expect(c.manager_authorize_pin(w.storeA, { ...noStaff, p_pin: "3333", p_terminal_id: w.t1 })).resolves.toMatchObject({ user_id: w.jm.user_id });
    // M-04 d63 / d34: the Owner now holds A with no initials; assigning them to B is refused as always.
    const aoSession = w.root.withSession(person(w.org.org_id, ao.user_id));
    await refused(c.user_assign(aoSession, { p_actor_user_id: ao.user_id, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null, p_user_id: ao.user_id, p_store_id: w.B.store_id }), "initials_required");
  });

  it("a value that does not clash is kept", async () => {
    const w = await world();
    const bo = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "B. Osei", p_initials: "BO", p_role: "owner", p_email: "bo@example.test", p_store_ids: [w.A.store_id], p_pin: "4444" });
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: bo.user_id });
    const sys = w.root.withSession(sysadminSession);
    await c.owner_recover(sys, { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: bo.user_id, p_owner_name: null, p_owner_email: null, p_replace_user_id: w.ownerId });
    expect(w.root.inspect().users.find((u) => u.user_id === bo.user_id)).toMatchObject({ active: true, initials: "BO", store_ids: [w.A.store_id] });
    await expect(c.manager_authorize_pin(w.storeA, { ...noStaff, p_pin: "4444", p_terminal_id: w.t1 })).resolves.toMatchObject({ user_id: bo.user_id });
    const last = w.root.inspect().log.filter((l) => l.subject_id === bo.user_id).map((l) => l.action);
    expect(last.slice(-2)).toEqual(["reactivated", "invite_sent"]);
  });
});

describe("A-110 — a System Administrator's functions accept only a sysadmin principal, and every other function refuses one (A-90)", () => {
  it("an S call on a store or personal session is refused; user_add on a sysadmin session is refused", async () => {
    const w = await world();
    const sCall = (client: FakeClient) => c.owner_reset_request(client, { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: w.ownerId });
    await refused(sCall(w.storeA), "role_refused");
    await refused(sCall(w.owner), "role_refused");
    await refused(c.user_add(w.root.withSession(sysadminSession), { ...w.asOwner, ...employee("K. Park", "KP", [w.A.store_id]) }), "no_tenant");
  });

  it("the actor must be the signed-in System Administrator, with an active row", async () => {
    const w = await world();
    const other = "5a5a5a5a-0000-4000-8000-000000000002";
    await refused(c.owner_reset_request(w.root.withSession(sysadminSession), { p_actor_user_id: other, p_org_id: w.org.org_id, p_user_id: w.ownerId }), "actor_mismatch");
    await refused(c.owner_reset_request(w.root.withSession({ ...sysadminSession, auth_uid: other }), { p_actor_user_id: other, p_org_id: w.org.org_id, p_user_id: w.ownerId }), "role_refused");
  });
});

describe("A-114 — auth_user_link is the service role's write-back and nobody else's", () => {
  it("the service role links an Auth user to a users row; a person or a sysadmin is refused", async () => {
    const w = await world();
    const authId = "a0a0a0a0-0000-4000-8000-000000000001";
    const service = w.root.withSession({ principal: "service", org_id: null, store_id: null, user_id: null, terminal_id: null });
    await refused(c.auth_user_link(w.owner, { p_kind: "user", p_row_id: w.jm.user_id, p_auth_user_id: authId }), "role_refused");
    await refused(c.auth_user_link(w.root.withSession(sysadminSession), { p_kind: "user", p_row_id: w.jm.user_id, p_auth_user_id: authId }), "role_refused");
    await expect(c.auth_user_link(service, { p_kind: "user", p_row_id: w.jm.user_id, p_auth_user_id: authId })).resolves.toEqual({ kind: "user", row_id: w.jm.user_id });
    await expect(c.auth_user_link(service, { p_kind: "store", p_row_id: w.A.store_id, p_auth_user_id: "a0a0a0a0-0000-4000-8000-000000000002" })).resolves.toEqual({ kind: "store", row_id: w.A.store_id });
    expect(w.root.inspect().users.find((u) => u.user_id === w.jm.user_id)!.auth_user_id).toBe(authId);
  });
});

describe("A-93 — nothing this order adds puts a PIN in an error", () => {
  it("a refused user_set_pin's error, serialised, contains no digit of the PIN", async () => {
    const w = await world();
    const err = await refused(c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_pin: "1111" }), "pin_clash");
    // Left out, as carrying digits that are not the PIN: the stack's line numbers,
    // the request_id (a uuid) and the SQLSTATE (finding 8 — `23505` happened to
    // hold no 1, so the check passed by coincidence of the code chosen).
    const { request_id, code, ...rest } = { ...err, message: err.message };
    expect(request_id).toMatch(UUID);
    expect(code).toBe(REFUSALS.pin_clash);
    expect(JSON.stringify(rest)).not.toMatch(/1/);
  });

  it("a malformed PIN's invalid_input error does not echo it", async () => {
    const w = await world();
    const err = await failed(c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_pin: "78a6" }));
    expect(err.code).toBe("invalid_input");
    // request_id is a uuid, which may itself contain "78a6".
    const { request_id: _id, ...rest } = { ...err, message: err.message, stack: err.stack };
    expect(JSON.stringify(rest)).not.toContain("78a6");
  });
});

describe("A-40 — the tenant is re-asserted in the function: the fake refuses a call whose session carries no Organization (A-4)", () => {
  it("a null Organization is refused", async () => {
    const w = await world();
    const orphan = w.root.withSession({ principal: "person", org_id: null, store_id: null, user_id: w.ownerId, terminal_id: null });
    await refused(c.user_add(orphan, { ...w.asOwner, ...employee("K. Park", "KP", [w.A.store_id]) }), "no_tenant");
    await refused(c.user_add(createFakeClient(), { ...w.asOwner, ...employee("K. Park", "KP", [w.A.store_id]) }), "no_tenant");
  });

  it("another Organization's rows are not found from this one", async () => {
    const w = await world();
    const org2 = await c.organization_create(w.root.withSession(sysadminSession), { p_actor_user_id: SYSADMIN, p_name: "Other", p_owner_name: "O. Ther", p_owner_email: "o@example.test" });
    const other = w.root.withSession(person(org2.org_id, org2.owner_user_id));
    await refused(c.user_deactivate(other, { p_actor_user_id: org2.owner_user_id, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null, p_user_id: w.yn.user_id }), "not_found");
  });

  it("on a personal session the actor is the session holder (§6)", async () => {
    const w = await world();
    await refused(c.user_add(w.owner, { ...w.asOwner, p_actor_user_id: w.jm.user_id, ...employee("K. Park", "KP", [w.A.store_id]) }), "actor_mismatch");
  });
});

describe("conventions §5 (M1 contracts order row 29) — createFakeClient({ session }) and withSession: a test states every principal it acts as, over one state", () => {
  it("an Employee added on the Owner's personal session resolves on the Store's store session", async () => {
    const w = await world();
    expect(w.storeA.session).toMatchObject({ principal: "store", store_id: w.A.store_id });
    expect(w.owner.session).toMatchObject({ principal: "person", user_id: w.ownerId });
    await c.user_add(w.owner, { ...w.asOwner, ...employee("K. Park", "KP", [w.A.store_id]) });
    await expect(c.actor_resolve(w.storeA, { p_initials: "KP", p_terminal_id: w.t1 })).resolves.toMatchObject({ display_name: "K. Park" });
  });
});

describe("conventions §5 (M1 contracts order row 30) — one SQLSTATE and one message key per kind of refusal, as the table says", () => {
  it("REFUSALS is exactly conventions §5's table", () => {
    const text = readFileSync(join(__dirname, "../docs/build/conventions.md"), "utf8");
    // The first table after the heading, wherever it sits: prose may come between them (#201 adds some).
    const section = text.split("**Refusals (M1 contracts order, row 30).**")[1]!;
    const table = section.slice(section.indexOf("\n| Kind |") + 1).split("\n\n")[0]!;
    expect(table.startsWith("| Kind |"), "conventions §5's refusal table was found").toBe(true);
    const fromDoc: Record<string, string> = {};
    for (const line of table.split("\n").slice(2)) {
      const cells = line.split("|").map((s) => s.trim());
      const code = cells[2]!.replace(/`/g, "");
      for (const key of cells[3]!.match(/`([a-z_]+)`/g) ?? []) fromDoc[key.replace(/`/g, "")] = code;
    }
    expect(REFUSALS).toEqual(fromDoc);
  });
});

// ── The M1 contracts review (orders/M1-contracts.md, Findings) ───────────────

/** A supabase-js double whose rpc answers this PostgREST error. */
const postgrestError = (error: { code: string; message: string; details?: string | null }) =>
  createSupabaseWaxClient({ schema: () => ({ async rpc() { return { data: null, error }; } }) } as never);

const anyCaller = { p_actor_user_id: "00000000-0000-4000-8000-000000000001", p_actor_initials: null, p_terminal_id: null, p_manager_pin: null };

describe("A-93, conventions §5 — the real client takes an error for a refusal only when its key and SQLSTATE agree (finding 1)", () => {
  it("a genuine not-null violation is rpc_failed, and its DETAIL reaches neither key, message nor detail", async () => {
    const client = postgrestError({ code: "23502", message: "null value in column \"org_id\" of relation \"user_pins\" violates not-null constraint", details: "Failing row contains (9d1f, null, $argon2id$1111)." });
    const err = await failed(c.user_set_pin(client, { ...anyCaller, p_user_id: "00000000-0000-4000-8000-000000000002", p_pin: "1111" }));
    // The key says failure; the code keeps the class (A-93 permits it), never the text.
    expect({ code: err.code, key: err.key, detail: err.detail }).toEqual({ code: "23502", key: "rpc_failed", detail: undefined });
    const { details: _raw, ...carried } = { ...err, message: err.message };
    expect(JSON.stringify(carried)).not.toMatch(/Failing row|user_pins|argon2/);
  });

  it("a refusal raised as the table says is a refusal, with its detail", async () => {
    const client = postgrestError({ code: "23505", message: "initials_clash", details: "E. Okafor" });
    const err = await refused(c.user_set_pin(client, { ...anyCaller, p_user_id: "00000000-0000-4000-8000-000000000002", p_pin: "1111" }), "initials_clash");
    expect(err.detail).toBe("E. Okafor");
  });

  it("a key raised with the wrong SQLSTATE — a forgotten `using errcode` answers P0001 — is rpc_failed, not a refusal", async () => {
    const client = postgrestError({ code: "P0001", message: "pin_clash" });
    const err = await failed(c.user_set_pin(client, { ...anyCaller, p_user_id: "00000000-0000-4000-8000-000000000002", p_pin: "1111" }));
    expect({ code: err.code, key: err.key }).toEqual({ code: "P0001", key: "rpc_failed" });
  });

  it("an expired session's PGRST301 is a failure whose code still says so (M1 order finding 15)", async () => {
    const client = postgrestError({ code: "PGRST301", message: "JWT expired" });
    const err = await failed(c.user_set_pin(client, { ...anyCaller, p_user_id: "00000000-0000-4000-8000-000000000002", p_pin: "1111" }));
    expect({ code: err.code, key: err.key }).toEqual({ code: "PGRST301", key: "rpc_failed" });
  });

  it("M-04 d32 — a DETAIL on a refusal whose row names none is dropped: a pin_clash cannot name the holder (M1 order finding 17)", async () => {
    const client = postgrestError({ code: "23505", message: "pin_clash", details: "J. Mbeki" });
    const err = await refused(c.user_set_pin(client, { ...anyCaller, p_user_id: "00000000-0000-4000-8000-000000000002", p_pin: "1111" }), "pin_clash");
    expect(err.detail).toBeUndefined();
    expect(JSON.stringify({ ...err, message: err.message })).not.toContain("Mbeki");
  });
});

describe("M-04 d39, E-01 d26 — a demotion to Employee clears the PIN, so a promotion back sets a new one, clash-checked (finding 2)", () => {
  it("JM demoted, KM given 2222 at A, JM promoted back: no PIN refused, 2222 a clash, a fresh one accepted — and 2222 still names KM", async () => {
    const w = await world();
    await c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "employee", p_email: null, p_pin: null });
    expect(w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id && l.action === "pin_cleared")).toHaveLength(1);
    const km = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "2222" });
    const back = { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "manager" as const, p_email: null };
    await refused(c.user_change_role(w.owner, { ...back, p_pin: null }), "pin_required");
    await refused(c.user_change_role(w.owner, { ...back, p_pin: "2222" }), "pin_clash");
    await expect(c.user_change_role(w.owner, { ...back, p_pin: "6666" })).resolves.toMatchObject({ user_id: w.jm.user_id });
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: km.user_id });
  });

  it("M-04 d39 — a demotion given a PIN is refused, as user_add refuses one for an Employee", async () => {
    const w = await world();
    const err = await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "employee", p_email: null, p_pin: "4321" }), "invalid_state");
    expect(err.detail).toBe("employee_has_no_pin");
    expect(w.root.inspect().users.find((u) => u.user_id === w.jm.user_id)!.role).toBe("manager");
  });
});

describe("M-04 d40, E-01 d26 — reactivation without a new PIN refuses one another Manager took meanwhile (finding 3)", () => {
  it("JM deactivated, KM given 2222 at A, JM's reactivation refused as a PIN clash", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "2222" });
    await refused(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: null }), "pin_clash");
    // M-04 d32: the refused clash is logged, against JM, and survives the refusal (M1 order finding 19).
    expect(w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id && l.action === "pin_clash_refused")).toHaveLength(1);
  });
});

describe("M-04 d27 — an Employee or a Manager holds at least one Store, so a demotion of an Owner holding none is refused (finding 4)", () => {
  it("an Owner with no Store can be demoted to neither Manager nor Employee", async () => {
    const w = await world();
    const ao = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: "AO", p_role: "owner", p_email: "ao@example.test", p_store_ids: [], p_pin: null });
    await c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_pin: "5555" });
    for (const to of ["manager", "employee"] as const) {
      const err = await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_role: to, p_email: null, p_pin: null }), "invalid_state");
      expect(err.detail).toBe("no_store");
    }
  });
});

describe("A-113 — an actor argument is verified or absent: a personal session refuses non-null p_actor_initials (finding 6)", () => {
  it("the Owner's call with initials on a personal session is refused", async () => {
    const w = await world();
    await refused(c.user_add(w.owner, { ...w.asOwner, p_actor_initials: "MC", ...employee("K. Park", "KP", [w.A.store_id]) }), "actor_mismatch");
  });
});

describe("A-94 — the refused PIN's record and the flag carry the request id and the principal (finding 7)", () => {
  it("five refusals: each refusal row and the closing flag are correlated and attributed to the store session", async () => {
    const w = await world();
    for (let i = 0; i < 5; i++) await refused(c.user_add(w.storeA, { ...w.atA(w.t1, "9999"), ...employee(`K. Park ${i}`, `K${i}`, [w.A.store_id]) }), "pin_refused");
    const s = w.root.inspect();
    expect(s.pinRefusals).toHaveLength(5);
    for (const r of s.pinRefusals) expect(r).toMatchObject({ principal: "store", request_id: expect.stringMatching(UUID) });
    expect(s.flags).toHaveLength(1);
    expect(s.flags[0]).toMatchObject({ principal: "store", request_id: expect.stringMatching(UUID) });
  });
});

describe("A-117 — a passkey enrolment is recorded through auth_user_link, and users.passkey_enrolled_at says a person has enrolled (finding 9)", () => {
  it("the passkey kind asserts the row's Auth user, sets passkey_enrolled_at once, and logs each enrolment", async () => {
    const w = await world();
    const service = w.root.withSession(serviceSession);
    const auth = crypto.randomUUID();
    // Not linked yet: there is no Auth user to compare against.
    await refused(c.auth_user_link(service, { p_kind: "passkey", p_row_id: w.jm.user_id, p_auth_user_id: auth }), "invalid_state");
    await c.auth_user_link(service, { p_kind: "user", p_row_id: w.jm.user_id, p_auth_user_id: auth });
    await refused(c.auth_user_link(service, { p_kind: "passkey", p_row_id: w.jm.user_id, p_auth_user_id: crypto.randomUUID() }), "invalid_state");
    await expect(c.auth_user_link(service, { p_kind: "passkey", p_row_id: w.jm.user_id, p_auth_user_id: auth })).resolves.toEqual({ kind: "passkey", row_id: w.jm.user_id });
    const first = w.root.inspect().users.find((u) => u.user_id === w.jm.user_id)!.passkey_enrolled_at;
    expect(first).toBe(T0.toISOString());
    w.clock.advance(60);
    await c.auth_user_link(service, { p_kind: "passkey", p_row_id: w.jm.user_id, p_auth_user_id: auth });
    // "has enrolled at least once": the first enrolment's time stands.
    expect(w.root.inspect().users.find((u) => u.user_id === w.jm.user_id)!.passkey_enrolled_at).toBe(first);
    expect(w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id && l.action === "passkey_enrolled")).toHaveLength(2);
  });

  it("the fake has no test-only enrolment hook: enrolment goes through the write surface", async () => {
    const w = await world();
    expect("enrolPasskey" in w.root).toBe(false);
  });

  it("an enrolment session reaches no function: no tenant for the Organization's, no role for an S function or the service role's", async () => {
    const w = await world();
    const enrolling = w.root.withSession({ principal: "enrolment", org_id: null, store_id: null, user_id: w.jm.user_id, terminal_id: null });
    await refused(c.user_add(enrolling, { ...w.asOwner, ...employee("K. Park", "KP", [w.A.store_id]) }), "no_tenant");
    await refused(c.owner_reset_request(enrolling, { p_actor_user_id: SYSADMIN, p_org_id: w.org.org_id, p_user_id: w.ownerId }), "role_refused");
    await refused(c.auth_user_link(enrolling, { p_kind: "passkey", p_row_id: w.jm.user_id, p_auth_user_id: crypto.randomUUID() }), "role_refused");
  });
});

describe("A-118 — a Server Action takes the invite's address from the function's return, never from a table (finding 10)", () => {
  it("a promotion with the email already on file returns it; a demotion returns none", async () => {
    const w = await world();
    const lp = await c.user_add(w.owner, { ...w.asOwner, ...employee("L. Park", "LP", [w.A.store_id], "lp@example.test") });
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: lp.user_id, p_role: "manager", p_email: null, p_pin: "4444" })).resolves.toEqual({ user_id: lp.user_id, invite: true, email: "lp@example.test" });
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: lp.user_id, p_role: "employee", p_email: null, p_pin: null })).resolves.toEqual({ user_id: lp.user_id, invite: false, email: null });
  });

  it("M-04 d42 — a promotion that changes the email logs it before and after, and the invite row names the address", async () => {
    const w = await world();
    const lp = await c.user_add(w.owner, { ...w.asOwner, ...employee("L. Park", "LP", [w.A.store_id], "lp@example.test") });
    await c.user_change_role(w.owner, { ...w.asOwner, p_user_id: lp.user_id, p_role: "manager", p_email: "lp.new@example.test", p_pin: "4444" });
    const log = w.root.inspect().log.filter((l) => l.subject_id === lp.user_id);
    expect(log.find((l) => l.action === "role_changed")).toMatchObject({
      before: { role: "employee", email: "lp@example.test" }, after: { role: "manager", email: "lp.new@example.test" },
    });
    expect(log.find((l) => l.action === "invite_sent")).toMatchObject({ after: { email: "lp.new@example.test" } });
  });

  it("owner_recover's output carries the email too (its success paths cannot be built through the write surface — order Evidence row 25)", () => {
    expect(Object.keys(c.OwnerRecoverOutput.shape).sort()).toEqual(["email", "invite", "user_id"]);
  });
});

function pascal(s: string) {
  return s.replace(/(^|_)([a-z0-9])/g, (_, __, ch: string) => ch.toUpperCase());
}

// ── M1 contracts, second pull request (orders/M1-contracts-2.md) ─────────────

describe("A-120 — manager_authorize_pin takes the staff session's actor beside the PIN; it attributes and never authorizes", () => {
  it("a verified pair is recorded on a refused PIN's row", async () => {
    const w = await world();
    await refused(c.manager_authorize_pin(w.storeA, { p_pin: "4321", p_terminal_id: w.t1, p_actor_user_id: w.yn.user_id, p_actor_initials: "YN" }), "pin_refused");
    expect(w.root.inspect().pinRefusals.at(-1)).toMatchObject({ terminal_id: w.t1, staff_user_id: w.yn.user_id });
  });

  it("no staff session open: both null, and the record says none", async () => {
    const w = await world();
    await refused(c.manager_authorize_pin(w.storeA, { p_pin: "4321", p_terminal_id: w.t1, ...noStaff }), "pin_refused");
    expect(w.root.inspect().pinRefusals.at(-1)).toMatchObject({ staff_user_id: null });
  });

  it("a pair that does not verify is actor_mismatch before the PIN is checked, so it neither counts nor reaches the record", async () => {
    const w = await world();
    const eo = await c.user_add(w.owner, { ...w.asOwner, ...employee("E. Ouellet", "EO", [w.B.store_id]) });
    for (let i = 0; i < 6; i++) {
      await refused(c.manager_authorize_pin(w.storeA, { p_pin: "4321", p_terminal_id: w.t1, p_actor_user_id: eo.user_id, p_actor_initials: "EO" }), "actor_mismatch");
    }
    expect(w.root.inspect().pinRefusals).toHaveLength(0);
    // The line is still open: six attempts that never reached the PIN closed nothing.
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.jm.user_id });
  });

  it("one of the pair without the other is invalid_input", async () => {
    const w = await world();
    const err = await failed(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, p_actor_user_id: w.yn.user_id, p_actor_initials: null }));
    expect(err.code).toBe("invalid_input");
  });

  it("the PIN alone decides whom it names: the staff session's actor is not the result", async () => {
    const w = await world();
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, p_actor_user_id: w.yn.user_id, p_actor_initials: "YN" }))
      .resolves.toEqual({ user_id: w.jm.user_id, display_name: "J. Mbeki", role: "manager" });
  });
});

describe("M-04 d40 — reactivation prompts for a new PIN when a Manager's has been given to someone else at one of their Stores", () => {
  async function jmAwayAndTaken() {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    const km = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "2222" });
    return { w, km };
  }

  it("no PIN given on a clash: refused unnamed, and logged (M-04 d32)", async () => {
    const { w } = await jmAwayAndTaken();
    const err = await refused(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: null }), "pin_clash");
    expect(err.detail).toBeUndefined();
    expect(w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id && l.action === "pin_clash_refused")).toHaveLength(1);
  });

  it("a fresh PIN reactivates with it, in one act; the new PIN names JM and 2222 still names KM", async () => {
    const { w, km } = await jmAwayAndTaken();
    await expect(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: "7777" })).resolves.toEqual({ user_id: w.jm.user_id });
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "7777", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.jm.user_id });
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: km.user_id });
    // Logged as changed, never as a value (M-04 d28).
    const log = w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id);
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["pin_set", "reactivated"]));
    expect(JSON.stringify(log)).not.toContain("7777");
  });

  it("a new PIN that clashes too is refused", async () => {
    const { w } = await jmAwayAndTaken();
    await refused(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: "2222" }), "pin_clash");
  });

  it("a PIN given for an Employee's reactivation is refused, as at Add (M-04 d28)", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id });
    const err = await refused(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id, p_initials: null, p_pin: "7777" }), "invalid_state");
    expect(err.detail).toBe("employee_has_no_pin");
  });
});

describe("M-04 d43 — any promotion into Manager or Owner invites someone who has never enrolled, Manager to Owner included", () => {
  it("a never-enrolled Manager promoted to Owner is invited, with the address; an enrolled one is not", async () => {
    const w = await world();
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "owner", p_email: null, p_pin: null }))
      .resolves.toEqual({ user_id: w.jm.user_id, invite: true, email: "jm@example.test" });
    const km = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "3333" });
    await enrol(w.root, km.user_id);
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: km.user_id, p_role: "owner", p_email: null, p_pin: null }))
      .resolves.toEqual({ user_id: km.user_id, invite: false, email: null });
  });

  it("a demotion never invites", async () => {
    const w = await world();
    await c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "owner", p_email: null, p_pin: null });
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "manager", p_email: null, p_pin: null }))
      .resolves.toMatchObject({ invite: false, email: null });
  });
});

describe("M-04 d44 — a promotion, Send reset and Re-send invite are refused for a deactivated Manager or Owner; reactivate first", () => {
  it("each of the three refused while JM is deactivated, and accepted after reactivation", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    const acts = {
      promote: () => c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "owner", p_email: null, p_pin: null }),
      reset: () => c.user_reset_request(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id }),
      resend: () => c.user_invite_resend(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id }),
    };
    for (const act of Object.values(acts)) {
      const err = await refused(act(), "invalid_state");
      expect(err.detail).toBe("inactive");
    }
    await c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: null });
    for (const act of [acts.resend, acts.reset, acts.promote]) await expect(act()).resolves.toBeTruthy();
  });
});

describe("M-04 d41, M-04 d50 — a Manager sets the PIN of a Manager who shares any one of their Stores, and never an Owner's", () => {
  it("JM (Manager at A), on a personal session: a Manager at A and B accepted; an Owner at A and B refused; a Manager at B only refused", async () => {
    const w = await world();
    const add = (name: string, initials: string, role: "manager" | "owner", stores: string[], pin: string) =>
      c.user_add(w.owner, { ...w.asOwner, p_display_name: name, p_initials: initials, p_role: role, p_email: `${initials.toLowerCase()}@example.test`, p_store_ids: stores, p_pin: pin });
    const mBoth = await add("A. Okoye", "AO", "manager", [w.A.store_id, w.B.store_id], "5555");
    const oBoth = await add("B. Osei", "BO", "owner", [w.A.store_id, w.B.store_id], "5656");
    const mBOnly = await add("C. Diallo", "CD", "manager", [w.B.store_id], "5757");
    const jm = w.root.withSession(person(w.org.org_id, w.jm.user_id));
    const asJm = { p_actor_user_id: w.jm.user_id, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null };
    await expect(c.user_set_pin(jm, { ...asJm, p_user_id: mBoth.user_id, p_pin: "5858" })).resolves.toEqual({ user_id: mBoth.user_id });
    for (const u of [oBoth, mBOnly]) {
      const err = await refused(c.user_set_pin(jm, { ...asJm, p_user_id: u.user_id, p_pin: "5959" }), "role_refused");
      expect(err.detail).toBe("owner");
    }
  });
});

// ── The M1-contracts-2 review (orders/M1-contracts-2.md, Findings) ───────────

describe("M-04 d40, M-04 d32 — a fresh PIN at reactivation that clashes too is refused unnamed, and logged", () => {
  it("JM away, KM given 2222, JM reactivated with 2222: pin_clash, no name, one logged refusal", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "2222" });
    const err = await refused(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: "2222" }), "pin_clash");
    expect(JSON.stringify({ ...err, message: err.message })).not.toContain("Moreau");
    expect(w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id && l.action === "pin_clash_refused")).toHaveLength(1);
  });
});

describe("M-04 d43 — an Employee promoted straight to Owner is invited while never enrolled", () => {
  it("YN, Employee, promoted to Owner with a PIN and an email: invited, to that address", async () => {
    const w = await world();
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id, p_role: "owner", p_email: "yn@example.test", p_pin: "4444" }))
      .resolves.toEqual({ user_id: w.yn.user_id, invite: true, email: "yn@example.test" });
  });
});

describe("M-04 d44 — Send reset and Re-send invite are refused for a deactivated Owner too", () => {
  it("a second Owner, deactivated: both links refused as inactive", async () => {
    const w = await world();
    const ao = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: null, p_role: "owner", p_email: "ao@example.test", p_store_ids: [], p_pin: null });
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: ao.user_id });
    for (const act of [c.user_reset_request, c.user_invite_resend]) {
      const err = await refused(act(w.owner, { ...w.asOwner, p_user_id: ao.user_id }), "invalid_state");
      expect(err.detail).toBe("inactive");
    }
  });
});

describe("A-120, E-01 d39 — five refusals at the pad with a verified pair close the line; the flag is the system's, and the refusals name the staff session", () => {
  it("the closing flag has no actor and points at the closure its five refusals carry, each naming the Employee", async () => {
    const w = await world();
    for (const pin of ["9001", "9002", "9003", "9004", "9005"]) {
      await refused(c.manager_authorize_pin(w.storeA, { p_pin: pin, p_terminal_id: w.t1, p_actor_user_id: w.yn.user_id, p_actor_initials: "YN" }), "pin_refused");
    }
    const s = w.root.inspect();
    expect(s.flags).toEqual([expect.objectContaining({ kind: "pin_line_closed", store_id: w.A.store_id, terminal_id: w.t1, actor_user_id: null, subject_type: "pin_line_closure" })]);
    const closure = s.flags[0]!.subject_id;
    expect(s.pinRefusals).toHaveLength(5);
    for (const r of s.pinRefusals) expect(r).toMatchObject({ staff_user_id: w.yn.user_id, counted: true, closure_id: closure });
  });
});

// ── The M1 review-keys contract change (plan §3 step 2) ──────────────────────

describe("E-01 d38 — the throttle counts digits tried, and only while the line is open", () => {
  const atA = (w: Awaited<ReturnType<typeof world>>, pin: string | null) =>
    c.user_add(w.storeA, { ...w.atA(w.t1, pin), ...employee("K. Park", "KP", [w.A.store_id]) });

  it("a missing PIN is refused pin_refused, and neither recorded nor counted", async () => {
    const w = await world();
    for (let i = 0; i < 6; i++) await refused(atA(w, null), "pin_refused");
    expect(w.root.inspect().pinRefusals).toHaveLength(0);
    await expect(atA(w, "2222")).resolves.toBeTruthy();
  });

  it("an attempt while closed is refused with the reopening time and recorded against the closure, not counted", async () => {
    const w = await world();
    for (const pin of ["9001", "9002", "9003", "9004", "9005"]) await refused(atA(w, pin), "pin_refused");
    const closure = w.root.inspect().flags[0]!.subject_id;
    w.clock.advance(5);
    for (const pin of ["9006", "2222"]) await refused(atA(w, pin), "pin_line_closed");
    const s = w.root.inspect();
    expect(s.pinRefusals.slice(5)).toEqual([0, 1].map(() => expect.objectContaining({ counted: false, closure_id: closure, staff_user_id: w.yn.user_id })));
    // Not counted: no second closure, and the reopening time did not move.
    expect(s.flags).toHaveLength(1);
    w.clock.advance(10);
    await expect(atA(w, "2222")).resolves.toBeTruthy();
  });

  it("a missing PIN while closed is pin_refused, not pin_line_closed, and is not recorded", async () => {
    const w = await world();
    for (const pin of ["9001", "9002", "9003", "9004", "9005"]) await refused(atA(w, pin), "pin_refused");
    await refused(atA(w, null), "pin_refused");
    expect(w.root.inspect().pinRefusals).toHaveLength(5);
  });

  it("the closure spends the five: the line reopens with an empty count", async () => {
    const w = await world();
    for (const pin of ["9001", "9002", "9003", "9004", "9005"]) await refused(atA(w, pin), "pin_refused");
    w.clock.advance(15);
    // Four more refusals at once, within fifteen minutes of the five: still open.
    for (const pin of ["9006", "9007", "9008", "9009"]) await refused(atA(w, pin), "pin_refused");
    await expect(atA(w, "2222")).resolves.toBeTruthy();
    expect(w.root.inspect().flags).toHaveLength(1);
  });

  it("a correct PIN clears nothing: four refusals, a success, and a fifth refusal close the line", async () => {
    const w = await world();
    for (const pin of ["9001", "9002", "9003", "9004"]) await refused(atA(w, pin), "pin_refused");
    await expect(atA(w, "2222")).resolves.toBeTruthy();
    await refused(atA(w, "9005"), "pin_refused");
    await refused(atA(w, "2222"), "pin_line_closed");
  });
});

describe("M-04 d48 — Set PIN is refused for a deactivated Manager or Owner; reactivate first", () => {
  it("refused invalid_state / inactive, and the PIN is unchanged", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    const err = await refused(c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_pin: "2468" }), "invalid_state");
    expect(err.detail).toBe("inactive");
    await c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: null });
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.jm.user_id });
  });
});

describe("A-128, A-132, A-87 — auth_user_link links a row once, an Auth user once, and never an Employee", () => {
  it("a row already linked is refused invalid_state / linked", async () => {
    const w = await world();
    const service = w.root.withSession(serviceSession);
    await c.auth_user_link(service, { p_kind: "user", p_row_id: w.jm.user_id, p_auth_user_id: crypto.randomUUID() });
    const err = await refused(c.auth_user_link(service, { p_kind: "user", p_row_id: w.jm.user_id, p_auth_user_id: crypto.randomUUID() }), "invalid_state");
    expect(err.detail).toBe("linked");
  });

  it("an Auth user linked anywhere — a person, a Store, a System Administrator — is refused invalid_state / auth_user_in_use", async () => {
    const w = await world();
    const service = w.root.withSession(serviceSession);
    const auth = crypto.randomUUID();
    await c.auth_user_link(service, { p_kind: "user", p_row_id: w.jm.user_id, p_auth_user_id: auth });
    const toStore = await refused(c.auth_user_link(service, { p_kind: "store", p_row_id: w.A.store_id, p_auth_user_id: auth }), "invalid_state");
    expect(toStore.detail).toBe("auth_user_in_use");
    const toSysadmin = await refused(c.auth_user_link(service, { p_kind: "user", p_row_id: w.ownerId, p_auth_user_id: SYSADMIN }), "invalid_state");
    expect(toSysadmin.detail).toBe("auth_user_in_use");
    expect(w.root.inspect().stores.find((s) => s.store_id === w.A.store_id)!.auth_user_id).toBeNull();
  });

  it("an Employee's row is refused invalid_state / employee", async () => {
    const w = await world();
    const err = await refused(c.auth_user_link(w.root.withSession(serviceSession), { p_kind: "user", p_row_id: w.yn.user_id, p_auth_user_id: crypto.randomUUID() }), "invalid_state");
    expect(err.detail).toBe("employee");
  });

  it("a null argument reaching the fake is invalid_input naming it; the wrapper refuses it first", async () => {
    const w = await world();
    const service = w.root.withSession(serviceSession);
    for (const [arg, args] of [
      ["p_kind", { p_kind: null, p_row_id: w.jm.user_id, p_auth_user_id: crypto.randomUUID() }],
      ["p_row_id", { p_kind: "user", p_row_id: null, p_auth_user_id: crypto.randomUUID() }],
      ["p_auth_user_id", { p_kind: "passkey", p_row_id: w.jm.user_id, p_auth_user_id: null }],
    ] as const) {
      const e = await service.rpc("auth_user_link", { ...args, p_request_id: crypto.randomUUID() }).then(() => null, (x: unknown) => x as RpcRefusal);
      expect(e).toMatchObject({ key: "invalid_input", code: REFUSALS.invalid_input, detail: arg });
    }
    await expect(c.auth_user_link(service, { p_kind: "user", p_row_id: null, p_auth_user_id: crypto.randomUUID() } as never)).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("conventions §5 — invalid_input and read_only are refusals the real client recognises", () => {
  it("22023 invalid_input keeps its detail; 25006 read_only is a refusal with none", async () => {
    const input = await failed(c.actor_resolve(postgrestError({ code: "22023", message: "invalid_input", details: "p_actor_initials" }), { p_initials: "YN", p_terminal_id: "00000000-0000-4000-8000-000000000009" }));
    expect(input).toMatchObject({ key: "invalid_input", code: "22023", detail: "p_actor_initials" });
    const ro = await failed(c.actor_resolve(postgrestError({ code: "25006", message: "read_only", details: "x" }), { p_initials: "YN", p_terminal_id: "00000000-0000-4000-8000-000000000009" }));
    expect(ro).toMatchObject({ key: "read_only", code: "25006" });
    expect(ro.detail).toBeUndefined();
  });
});

// ── M1 contracts, third pull request (orders/M1-contracts-3.md) ──────────────

describe("M-04 d46 — no role change for a deactivated person, promotion or demotion, Employee included; reactivate first", () => {
  it("a deactivated Manager's demotion and a deactivated Employee's promotion are refused, and accepted after reactivation", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id });
    const demote = () => c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "employee", p_email: null, p_pin: null });
    const promote = () => c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id, p_role: "manager", p_email: "yn@example.test", p_pin: "4444" });
    const logBefore = w.root.inspect().log.length;
    for (const act of [demote, promote]) {
      const err = await refused(act(), "invalid_state");
      expect(err.detail).toBe("inactive");
    }
    const snap = w.root.inspect();
    expect(snap.users.find((u) => u.user_id === w.jm.user_id)!.role).toBe("manager");
    expect(snap.users.find((u) => u.user_id === w.yn.user_id)!.role).toBe("employee");
    // The refusals wrote nothing: no role change, no invite.
    expect(snap.log).toHaveLength(logBefore);
    await c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: null });
    await c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id, p_initials: null, p_pin: null });
    await expect(demote()).resolves.toMatchObject({ user_id: w.jm.user_id });
    await expect(promote()).resolves.toMatchObject({ user_id: w.yn.user_id, invite: true });
  });

  it("a deactivated Owner's demotion is refused too (the review's finding 1)", async () => {
    const w = await world();
    const ao = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "A. Okoye", p_initials: "AO", p_role: "owner", p_email: "ao@example.test", p_store_ids: [w.A.store_id], p_pin: "5555" });
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: ao.user_id });
    const err = await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: ao.user_id, p_role: "manager", p_email: null, p_pin: null }), "invalid_state");
    expect(err.detail).toBe("inactive");
  });
});

describe("M-04 d47 — reactivation is refused for someone already active, and takes a new PIN only on decision 40's clash", () => {
  it("reactivating an active Manager is refused, and writes no reactivation", async () => {
    const w = await world();
    const err = await refused(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: null }), "invalid_state");
    expect(err.detail).toBe("active");
    expect(w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id && l.action === "reactivated")).toHaveLength(0);
  });

  it("a new PIN when nothing clashes is refused, and the old PIN stands; Set PIN is the way to change it", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    const err = await refused(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: "7777" }), "invalid_state");
    expect(err.detail).toBe("pin_not_needed");
    await c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: null });
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.jm.user_id });
  });

  it("decision 40's clash still takes a fresh PIN", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "2222" });
    await expect(c.user_reactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_initials: null, p_pin: "7777" })).resolves.toEqual({ user_id: w.jm.user_id });
  });
});

// ── The M-04 D M1 review's decisions (M-04 d50–d54, E-01 d40; 2026-11-01) ────

describe("M-04 d51 — every act that sets a PIN runs on a personal session only, refused at the till before any PIN is read", () => {
  it("Set PIN, Add of a Manager, a promotion with a PIN and a reactivation with a new PIN are each refused role_refused / person on a store session, and nothing is recorded", async () => {
    const w = await world();
    await c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    // A wrong PIN, so a refusal recorded at the pad would show in pinRefusals.
    const at = w.atA(w.t1, "9999");
    const acts = [
      c.user_set_pin(w.storeA, { ...at, p_user_id: w.ownerId, p_pin: "4242" }),
      c.user_add(w.storeA, { ...at, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "3333" }),
      c.user_change_role(w.storeA, { ...at, p_user_id: w.yn.user_id, p_role: "manager", p_email: "yn@example.test", p_pin: "4444" }),
      c.user_reactivate(w.storeA, { ...at, p_user_id: w.jm.user_id, p_initials: null, p_pin: "4545" }),
    ];
    const before = w.root.inspect();
    for (const act of acts) {
      const err = await refused(act, "role_refused");
      expect(err.detail).toBe("person");
    }
    const after = w.root.inspect();
    expect(after.pinRefusals).toHaveLength(before.pinRefusals.length);
    expect(after.log).toHaveLength(before.log.length);
  });

  it("the till keeps the acts that set no PIN: an Owner's PIN promotes a Manager who already holds one", async () => {
    const w = await world();
    await expect(c.user_change_role(w.storeA, { ...w.atA(w.t1, "1111"), p_user_id: w.jm.user_id, p_role: "owner", p_email: null, p_pin: null }))
      .resolves.toMatchObject({ user_id: w.jm.user_id });
  });
});

describe("M-04 d52 — a promotion carrying a PIN is refused when the person already holds one; changing it is Set PIN's", () => {
  it("JM (holds 2222) promoted to Owner with 7777: invalid_state / pin_not_needed, role and PIN unchanged; without one, accepted", async () => {
    const w = await world();
    const promote = { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "owner" as const, p_email: null };
    const err = await refused(c.user_change_role(w.owner, { ...promote, p_pin: "7777" }), "invalid_state");
    expect(err.detail).toBe("pin_not_needed");
    expect(w.root.inspect().users.find((u) => u.user_id === w.jm.user_id)!.role).toBe("manager");
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2222", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.jm.user_id });
    await expect(c.user_change_role(w.owner, { ...promote, p_pin: null })).resolves.toMatchObject({ user_id: w.jm.user_id });
  });
});

describe("M-04 d53 — a demotion carrying an email is refused; an address changes through Correct", () => {
  it("JM demoted to Employee with an email: invalid_state / email_not_needed, nothing changed; without one, accepted", async () => {
    const w = await world();
    const demote = { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "employee" as const, p_pin: null };
    const err = await refused(c.user_change_role(w.owner, { ...demote, p_email: "elsewhere@example.test" }), "invalid_state");
    expect(err.detail).toBe("email_not_needed");
    const jm = w.root.inspect().users.find((u) => u.user_id === w.jm.user_id)!;
    expect({ role: jm.role, email: jm.email }).toEqual({ role: "manager", email: "jm@example.test" });
    await expect(c.user_change_role(w.owner, { ...demote, p_email: null })).resolves.toMatchObject({ user_id: w.jm.user_id });
  });
});

describe("M-04 d54 — deactivating someone already deactivated is refused, and nothing is logged", () => {
  it("JM deactivated twice: the second is invalid_state / inactive, and the log holds one deactivation", async () => {
    const w = await world();
    const act = () => c.user_deactivate(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id });
    await act();
    const err = await refused(act(), "invalid_state");
    expect(err.detail).toBe("inactive");
    expect(w.root.inspect().log.filter((l) => l.subject_id === w.jm.user_id && l.action === "deactivated")).toHaveLength(1);
  });
});

describe("E-01 d40 — unassigning a Manager from the Store their personal session picked clears the pick", () => {
  it("JM, at A and B with A picked, is unassigned from A: the pick is empty and only B is offered", async () => {
    const w = await world();
    await c.user_assign(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_store_id: w.B.store_id });
    const jm = w.root.withSession(person(w.org.org_id, w.jm.user_id));
    const asJm = { p_actor_user_id: w.jm.user_id, p_actor_initials: null, p_terminal_id: null };
    await c.session_select_store(jm, { ...asJm, p_store_id: w.A.store_id });
    await c.user_unassign(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_store_id: w.A.store_id });
    await expect(c.session_select_store(jm, { ...asJm, p_store_id: null })).resolves.toEqual({
      selected_store_id: null, stores: [{ store_id: w.B.store_id, trading_name: "Plateau" }],
    });
  });
});

// ── The rework review's decisions (M-04 d55–d58, E-01 d40 as written; 2026-11-01) ──

/** K. Moreau, a second Manager at A whose PIN the Owner sets, and J. Mbeki's own personal session. */
async function twoManagers() {
  const w = await world();
  const km = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: "3333" });
  const jm = w.root.withSession(person(w.org.org_id, w.jm.user_id));
  const asJm = { p_actor_user_id: w.jm.user_id, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null };
  return { ...w, km, jmSession: jm, asJm };
}

describe("M-04 d55 — a PIN a Manager set does not carry into Owner standing; one an Owner or its holder set does", () => {
  it("JM sets KM's PIN; promoted to Owner without a new one, KM is refused pin_required, and the escalation the review reproduced fails", async () => {
    const w = await twoManagers();
    await c.user_set_pin(w.jmSession, { ...w.asJm, p_user_id: w.km.user_id, p_pin: "2468" });
    const promote = { ...w.asOwner, p_user_id: w.km.user_id, p_role: "owner" as const, p_email: null };
    await refused(c.user_change_role(w.owner, { ...promote, p_pin: null }), "pin_required");
    expect(w.root.inspect().users.find((u) => u.user_id === w.km.user_id)!.role).toBe("manager");
    // With a new PIN, on the Owner's personal session (M-04 d51): accepted, and the old one is gone.
    await expect(c.user_change_role(w.owner, { ...promote, p_pin: "5173" })).resolves.toMatchObject({ user_id: w.km.user_id });
    await refused(c.user_change_role(w.storeA, { ...w.atA(w.t1, "2468"), p_user_id: w.jm.user_id, p_role: "owner", p_email: null, p_pin: null }), "pin_refused");
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "5173", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.km.user_id, role: "owner" });
  });

  it("a PIN its holder set carries: JM sets their own, and is promoted to Owner without one", async () => {
    const w = await twoManagers();
    await c.user_set_pin(w.jmSession, { ...w.asJm, p_user_id: w.jm.user_id, p_pin: "8042" });
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.jm.user_id, p_role: "owner", p_email: null, p_pin: null }))
      .resolves.toMatchObject({ user_id: w.jm.user_id });
  });

  it("a PIN an Owner set carries, so M-04 d52 still refuses a second one: pin_not_needed", async () => {
    const w = await twoManagers();
    const err = await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.km.user_id, p_role: "owner", p_email: null, p_pin: "5173" }), "invalid_state");
    expect(err.detail).toBe("pin_not_needed");
  });

  it("an Owner demoted, given a PIN by a Manager, and promoted again needs a new one", async () => {
    const w = await twoManagers();
    const own = { ...w.asOwner, p_email: null };
    await c.user_change_role(w.owner, { ...own, p_user_id: w.km.user_id, p_role: "owner", p_pin: null });
    await c.user_change_role(w.owner, { ...own, p_user_id: w.km.user_id, p_role: "manager", p_pin: null });
    await c.user_set_pin(w.jmSession, { ...w.asJm, p_user_id: w.km.user_id, p_pin: "2468" });
    await refused(c.user_change_role(w.owner, { ...own, p_user_id: w.km.user_id, p_role: "owner", p_pin: null }), "pin_required");
  });
});

describe("M-04 d61 — the new PIN at a promotion into Owner must differ from the Manager-set one it replaces", () => {
  it("JM sets KM's PIN 2468; promoted to Owner with 2468, KM is refused pin_required and nothing changes; with 1357, accepted and the old PIN is gone", async () => {
    const w = await twoManagers();
    await c.user_set_pin(w.jmSession, { ...w.asJm, p_user_id: w.km.user_id, p_pin: "2468" });
    const before = w.root.inspect().log.length;
    const promote = { ...w.asOwner, p_user_id: w.km.user_id, p_role: "owner" as const, p_email: null };
    await refused(c.user_change_role(w.owner, { ...promote, p_pin: "2468" }), "pin_required");
    expect(w.root.inspect().users.find((u) => u.user_id === w.km.user_id)!.role).toBe("manager");
    expect(w.root.inspect().log.length).toBe(before);
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2468", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.km.user_id, role: "manager" });
    await expect(c.user_change_role(w.owner, { ...promote, p_pin: "1357" })).resolves.toMatchObject({ user_id: w.km.user_id });
    await refused(c.manager_authorize_pin(w.storeA, { p_pin: "2468", p_terminal_id: w.t1, ...noStaff }), "pin_refused");
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "1357", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.km.user_id, role: "owner" });
  });

  it("a PIN an Owner set carries, so the same digits at the promotion are still pin_not_needed, not d61's refusal", async () => {
    const w = await twoManagers();
    const err = await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.km.user_id, p_role: "owner", p_email: null, p_pin: "3333" }), "invalid_state");
    expect(err.detail).toBe("pin_not_needed");
  });
});

describe("M-04 d62 — Set PIN refuses the same digits over a Manager-set PIN, by an Owner or the holder", () => {
  it("JM sets KM's PIN 2468; the Owner re-sets 2468 — pin_required, nothing logged; KM re-sets their own 2468 — pin_required; the Owner sets 1357 — accepted and Owner-set, so a promotion then carries it", async () => {
    const w = await twoManagers();
    await c.user_set_pin(w.jmSession, { ...w.asJm, p_user_id: w.km.user_id, p_pin: "2468" });
    const before = w.root.inspect().log.length;
    await refused(c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: w.km.user_id, p_pin: "2468" }), "pin_required");
    const km = w.root.withSession(person(w.org.org_id, w.km.user_id));
    const asKm = { p_actor_user_id: w.km.user_id, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null };
    await refused(c.user_set_pin(km, { ...asKm, p_user_id: w.km.user_id, p_pin: "2468" }), "pin_required");
    expect(w.root.inspect().log.length).toBe(before);
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "2468", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.km.user_id, role: "manager" });
    await expect(c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: w.km.user_id, p_pin: "1357" })).resolves.toEqual({ user_id: w.km.user_id });
    // Owner-set now: the promotion into Owner carries it (M-04 d55), and a PIN with it is pin_not_needed (d52).
    await expect(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.km.user_id, p_role: "owner", p_email: null, p_pin: null })).resolves.toMatchObject({ user_id: w.km.user_id });
    await expect(c.manager_authorize_pin(w.storeA, { p_pin: "1357", p_terminal_id: w.t1, ...noStaff })).resolves.toMatchObject({ user_id: w.km.user_id, role: "owner" });
  });

  it("a Manager re-setting a Manager-set PIN to the same digits is accepted and it stays Manager-set", async () => {
    const w = await twoManagers();
    await c.user_set_pin(w.jmSession, { ...w.asJm, p_user_id: w.km.user_id, p_pin: "2468" });
    await expect(c.user_set_pin(w.jmSession, { ...w.asJm, p_user_id: w.km.user_id, p_pin: "2468" })).resolves.toEqual({ user_id: w.km.user_id });
    await refused(c.user_change_role(w.owner, { ...w.asOwner, p_user_id: w.km.user_id, p_role: "owner", p_email: null, p_pin: null }), "pin_required");
  });
});

describe("M-04 d56 — clearing a PIN is logged only when one was held", () => {
  it("a Store-less Owner with no PIN: the clear succeeds and writes nothing; with one, it is logged once", async () => {
    const w = await world();
    const ow = await c.user_add(w.owner, { ...w.asOwner, p_display_name: "R. Okafor", p_initials: null, p_role: "owner", p_email: "ro@example.test", p_store_ids: [], p_pin: null });
    const clear = () => c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: ow.user_id, p_pin: null });
    const cleared = () => w.root.inspect().log.filter((l) => l.subject_id === ow.user_id && l.action === "pin_cleared");
    await expect(clear()).resolves.toEqual({ user_id: ow.user_id });
    expect(cleared()).toHaveLength(0);
    await c.user_set_pin(w.owner, { ...w.asOwner, p_user_id: ow.user_id, p_pin: "6060" });
    await clear();
    expect(cleared()).toHaveLength(1);
  });
});

describe("M-04 d57 — a Correct that changes nothing writes nothing", () => {
  it("every field omitted, or given its current value: no corrected entry; a real change is logged", async () => {
    const w = await world();
    const corrected = () => w.root.inspect().log.filter((l) => l.subject_id === w.yn.user_id && l.action === "corrected");
    await expect(c.user_correct(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id })).resolves.toEqual({ user_id: w.yn.user_id });
    await c.user_correct(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id, p_initials: " yn ", p_display_name: "Y. Nakamura" });
    expect(corrected()).toHaveLength(0);
    await c.user_correct(w.owner, { ...w.asOwner, p_user_id: w.yn.user_id, p_display_name: "Yui Nakamura" });
    expect(corrected()).toHaveLength(1);
  });
});

describe("M-04 d58 — every Add of a Manager or Owner is refused at the till, PIN or not; the till adds Employees", () => {
  it("a Store-less Owner and a Manager without a PIN, at the till: role_refused / person, nothing recorded; an Employee is added", async () => {
    const w = await world();
    const at = w.atA(w.t1, "1111");
    const before = w.root.inspect();
    for (const act of [
      c.user_add(w.storeA, { ...at, p_display_name: "R. Okafor", p_initials: null, p_role: "owner", p_email: "ro@example.test", p_store_ids: [], p_pin: null }),
      c.user_add(w.storeA, { ...at, p_display_name: "K. Moreau", p_initials: "KM", p_role: "manager", p_email: "km@example.test", p_store_ids: [w.A.store_id], p_pin: null }),
    ]) {
      const err = await refused(act, "role_refused");
      expect(err.detail).toBe("person");
    }
    const after = w.root.inspect();
    expect({ users: after.users.length, log: after.log.length, refusals: after.pinRefusals.length })
      .toEqual({ users: before.users.length, log: before.log.length, refusals: before.pinRefusals.length });
    await expect(c.user_add(w.storeA, { ...at, ...employee("A. Diallo", "AD", [w.A.store_id]) })).resolves.toMatchObject({ invite: false });
  });
});

describe("E-01 d40 — an Owner's pick stands when they are unassigned from it; an Owner reaches every Store", () => {
  it("the Owner, at A and B with A picked, is unassigned from A: the pick is still A", async () => {
    const w = await world();
    await c.user_assign(w.owner, { ...w.asOwner, p_user_id: w.ownerId, p_store_id: w.B.store_id });
    const asMe = { p_actor_user_id: w.ownerId, p_actor_initials: null, p_terminal_id: null };
    await c.session_select_store(w.owner, { ...asMe, p_store_id: w.A.store_id });
    await c.user_unassign(w.owner, { ...w.asOwner, p_user_id: w.ownerId, p_store_id: w.A.store_id });
    await expect(c.session_select_store(w.owner, { ...asMe, p_store_id: null })).resolves.toMatchObject({ selected_store_id: w.A.store_id });
  });
});

// M1-contracts-4: the contracts check an id the way Postgres's uuid type does.
// The seed's fabricated System Administrator id is a valid Postgres uuid whose
// version and variant nibbles are not RFC 9562's, and Zod's uuid() refused it.
const SEEDED_OLD = "00000000-0000-0000-5eed-000000000001";

describe("A-110 — the seed's System Administrator can act through the S contracts (M1-contracts-4 row 1)", () => {
  it("an S wrapper takes an id of any version and variant, and still refuses one that is not an id", async () => {
    const root = createFakeClient({ session: { ...sysadminSession, auth_uid: SEEDED_OLD }, sysadmins: [{ auth_user_id: SEEDED_OLD, name: "Seed System Administrator" }] });
    await expect(c.organization_create(root, { p_actor_user_id: SEEDED_OLD, p_name: "Seeded", p_owner_name: "S. Owner", p_owner_email: "so@example.test" }))
      .resolves.toMatchObject({ org_id: expect.any(String) });
    for (const bad of ["not-a-uuid", "", SEEDED_OLD.slice(1), SEEDED_OLD + "1"]) {
      expect((await failed(c.organization_create(root, { p_actor_user_id: bad, p_name: "X", p_owner_name: "Y", p_owner_email: "y@example.test" }))).code).toBe("invalid_input");
    }
  });
});

describe("A-98, A-4 — one id schema, matching Postgres uuid, on every id field (M1-contracts-4 row 2)", () => {
  it("no contract uses Zod's uuid() in any form, no id field is typed with raw zod; the shared id schema takes the seeded id and refuses a non-id", async () => {
    const { readdirSync } = await import("node:fs");
    const src = join(__dirname, "../packages/contracts/src");
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const text = readFileSync(join(src, f), "utf8");
      // uuid(), uuid({ ... }), uuidv4(), uuidv7(): every form brings back the version check.
      expect(text, f).not.toMatch(/\.uuid(v\d)?\(/);
      // An id-named field takes the one shared schema, never its own z.string() (row 2).
      expect(text, f).not.toMatch(/\b\w+_id\??:\s*z\./);
    }
    expect(c.id.safeParse(SEEDED_OLD).success).toBe(true);
    expect(c.id.safeParse("not-a-uuid").success).toBe(false);
  });
});
