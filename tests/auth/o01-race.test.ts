// O-01 D M1, rows 12, 13, 33 and 34 — two sessions at once, through PostgREST.
//
// A-138's lock order, A-140's re-check, A-142's position under the Organization's
// row and O-01 d18's check under that lock exist for races one pgTAP session
// cannot show. Each act is a real request (one PostgREST transaction each); the
// overlap is forced, not hoped for, by a blocker (./race.ts) holding the row the
// acts must wait on, released only once they are seen waiting.
//
//   Row 12 — two Owners create a Store at once: both accepted, positions 2 and 3.
//   Row 13 — an Owner's store_create waits on the Organization's row while a second
//            Owner demotes them: refused role_refused / owner, no Store.
//   Row 33 — auth_user_link ('store') and store_account_email_set on one unlinked
//            Store: whichever commits first, the other sees it.
//   Row 34 — two store_create calls with one store account email: one Store, the
//            other refused invalid_input / p_store_account_email, its position unused.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authCall, createAuthUser, deleteAuthUser, exec, linkSession, local, passwordSignIn, read, rest, runId } from "./harness";
import { enrolAndSignIn, passkeyPage } from "./browser";
import { makeOrg, type Org } from "./fixtures";
import { holding, self, until, waiting, waitingSql } from "./race";

async function storeSession(org: Org): Promise<string> {
  const r = await passwordSignIn(org.storeAccount.email, org.storeAccount.password);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.access_token as string;
}

/** store_create at Store A's till under EE's staff session, authorised by `pin` (O-01 d1, M-04 d31). */
function createAtTill(org: Org, token: string, pin: string, name: string, email: string) {
  return rest("/rpc/store_create", token, {
    method: "POST",
    schema: "app",
    body: {
      p_actor_user_id: org.people.employee!.id,
      p_actor_initials: "EE",
      p_request_id: randomUUID(),
      p_terminal_id: org.terminalA,
      p_manager_pin: pin,
      p_trading_name: name,
      p_store_account_email: email,
    },
  });
}

/** A demotion to Manager at Store A's till, authorised by `pin`. */
function demoteAtTill(org: Org, token: string, pin: string, subject: string) {
  return rest("/rpc/user_change_role", token, {
    method: "POST",
    schema: "app",
    body: {
      p_actor_user_id: org.people.employee!.id,
      p_actor_initials: "EE",
      p_request_id: randomUUID(),
      p_terminal_id: org.terminalA,
      p_manager_pin: pin,
      p_user_id: subject,
      p_role: "manager",
      p_email: null,
      p_pin: null,
    },
  });
}

const storesOf = (org: Org) =>
  read<{ trading_name: string; position: number; store_account_email: string | null; store_number: number }>(
    `select trading_name, position, store_account_email, store_number from public.stores where org_id = '${org.orgId}' order by position`,
  );

/** The fixture's Store B, which nobody holds, is removed so the Organization has one Store at position 1. */
function oneStore(org: Org) {
  exec(`delete from public.stores where id = '${org.storeB}';`);
}

describe("O-01 D M1 row 12 — A-142, A-138 step 1a: two Owners creating a Store at once serialise on the Organization's row", () => {
  let org: Org;
  let token: string;

  beforeAll(async () => {
    org = await makeOrg(runId(), [
      { key: "employee", role: "employee", initials: "EE", stores: ["A"] },
      { key: "o1", role: "owner", initials: "O1", stores: ["A"], pin: "5101" },
      { key: "o2", role: "owner", initials: "O2", stores: ["A"], pin: "5102" },
    ]);
    oneStore(org);
    token = await storeSession(org);
  });

  afterAll(async () => {
    await org?.cleanup();
  });

  it("A-142 — both wait on the Organization's row; both are accepted, at positions 2 and 3, never two of one", async () => {
    const run = runId();
    const b = await holding(org.orgId, `o01_12_${run}`, `${waitingSql("store_create", self)} >= 2`, "organizations");
    let r1!: Awaited<ReturnType<typeof rest>>;
    let r2!: Awaited<ReturnType<typeof rest>>;
    try {
      const one = createAtTill(org, token, "5101", "Race One", `race-one-${run}@wx.test`);
      await until("the first store_create to wait on the Organization's row", b, () => waiting("store_create", b) === 1);
      const two = createAtTill(org, token, "5102", "Race Two", `race-two-${run}@wx.test`);
      const [a, c, rb] = await Promise.all([one, two, b.done]);
      r1 = a;
      r2 = c;
      expect(rb.status, `blocker: ${rb.out}`).toBe(0);
    } finally {
      await b.stop();
    }
    console.log(`O-01 row 12 race: O1's store_create -> ${r1.status} ${JSON.stringify(r1.body)}`);
    console.log(`O-01 row 12 race: O2's store_create -> ${r2.status} ${JSON.stringify(r2.body)}`);
    console.log(`O-01 row 12 race: after ${JSON.stringify(storesOf(org))}`);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect([r1.body.position, r2.body.position].sort()).toEqual([2, 3]);
    expect(storesOf(org).map((s) => s.position)).toEqual([1, 2, 3]);
  });
});

describe("O-01 D M1 row 13 — A-140: store_create re-checks its authoriser after the Organization's lock", () => {
  let org: Org;
  let token: string;

  beforeAll(async () => {
    org = await makeOrg(runId(), [
      { key: "employee", role: "employee", initials: "EE", stores: ["A"] },
      { key: "x", role: "owner", initials: "OX", stores: ["A"], pin: "5201" },
      { key: "y", role: "owner", initials: "OY", stores: ["A"], pin: "5202" },
    ]);
    oneStore(org);
    token = await storeSession(org);
  });

  afterAll(async () => {
    await org?.cleanup();
  });

  it("A-140 — X's store_create waits on the Organization's row while Y demotes X: refused role_refused / owner (403), no Store written", async () => {
    const p = org.people;
    const run = runId();
    // Released once X's create waits and Y's demotion of X has committed.
    const b = await holding(org.orgId, `o01_13_${run}`,
      `${waitingSql("store_create", self)} >= 1 and (select role from public.users where id = '${p.x!.id}') = 'manager'`, "organizations");
    let created!: Awaited<ReturnType<typeof rest>>;
    let demoted!: Awaited<ReturnType<typeof rest>>;
    try {
      const creating = createAtTill(org, token, "5201", "Never Made", `never-${run}@wx.test`);
      await until("X's store_create to wait on the Organization's row", b, () => waiting("store_create", b) === 1);
      demoted = await demoteAtTill(org, token, "5202", p.x!.id);
      const [r, rb] = await Promise.all([creating, b.done]);
      created = r;
      expect(rb.status, `blocker: ${rb.out}`).toBe(0);
    } finally {
      await b.stop();
    }
    console.log(`O-01 row 13 race: Y demotes X -> ${demoted.status} ${JSON.stringify(demoted.body)}`);
    console.log(`O-01 row 13 race: X's store_create -> ${created.status} ${JSON.stringify(created.body)}`);
    console.log(`O-01 row 13 race: after ${JSON.stringify(storesOf(org))}`);
    expect(demoted.status).toBe(200);
    expect(created.status).toBe(403);
    expect(created.body).toMatchObject({ code: "42501", message: "role_refused", details: "owner" });
    expect(storesOf(org).map((s) => s.trading_name)).toEqual(["Store A"]);
    const logged = read<{ n: number }>(`select count(*)::int as n from public.organizations o, jsonb_array_elements(o.log) e
                                         where o.id = '${org.orgId}' and e ->> 'action' = 'store_created'`)[0]!.n;
    expect(logged, "no organizations.log store_created entry").toBe(0);
  });
});

describe("O-01 D M1 row 34 — O-01 d18: two store_create calls with one store account email, under the Organization's lock", () => {
  let org: Org;
  let token: string;

  beforeAll(async () => {
    org = await makeOrg(runId(), [
      { key: "employee", role: "employee", initials: "EE", stores: ["A"] },
      { key: "o1", role: "owner", initials: "O1", stores: ["A"], pin: "5401" },
      { key: "o2", role: "owner", initials: "O2", stores: ["A"], pin: "5402" },
    ]);
    oneStore(org);
    token = await storeSession(org);
  });

  afterAll(async () => {
    await org?.cleanup();
  });

  it("O-01 d18 — exactly one Store is written; the other is refused invalid_input / p_store_account_email, and its position is unused", async () => {
    const run = runId();
    const email = `same-${run}@wx.test`;
    const b = await holding(org.orgId, `o01_34_${run}`, `${waitingSql("store_create", self)} >= 2`, "organizations");
    let r1!: Awaited<ReturnType<typeof rest>>;
    let r2!: Awaited<ReturnType<typeof rest>>;
    try {
      const one = createAtTill(org, token, "5401", "Same One", email);
      await until("the first store_create to wait on the Organization's row", b, () => waiting("store_create", b) === 1);
      const two = createAtTill(org, token, "5402", "Same Two", ` ${email.toUpperCase()} `);
      const [a, c, rb] = await Promise.all([one, two, b.done]);
      r1 = a;
      r2 = c;
      expect(rb.status, `blocker: ${rb.out}`).toBe(0);
    } finally {
      await b.stop();
    }
    console.log(`O-01 row 34 race: first store_create -> ${r1.status} ${JSON.stringify(r1.body)}`);
    console.log(`O-01 row 34 race: second store_create (same address, other case, spaces) -> ${r2.status} ${JSON.stringify(r2.body)}`);
    const results = [r1, r2].map((r) => r.status).sort();
    expect(results).toEqual([200, 400]);
    const refused = r1.status === 400 ? r1 : r2;
    expect(refused.body).toMatchObject({ code: "22023", message: "invalid_input", details: "p_store_account_email" });
    const after = storesOf(org);
    console.log(`O-01 row 34 race: after ${JSON.stringify(after)}`);
    expect(after.filter((s) => s.store_account_email?.toLowerCase().trim() === email)).toHaveLength(1);
    expect(after.map((s) => s.position)).toEqual([1, 2]);
    // The refused call used no position: the next creation takes 3.
    const next = await createAtTill(org, token, "5401", "Next One", `next-${run}@wx.test`);
    console.log(`O-01 row 34 race: the next store_create -> ${next.status} ${JSON.stringify(next.body)}`);
    expect(next.status).toBe(200);
    expect(next.body.position).toBe(3);
  });
});

describe("O-01 D M1 row 33 — A-159: auth_user_link and store_account_email_set on one unlinked Store", () => {
  let org: Org;
  let sysadminId: string;
  let sysadminToken: string;
  const authIds: string[] = [];

  beforeAll(async () => {
    org = await makeOrg(runId(), [], [{ active: true }]);
    sysadminId = org.sysadmins[0]!;
    const admin = await authCall(`/admin/users/${sysadminId}`, { method: "GET", key: "secret" });
    const page = await passkeyPage();
    try {
      const l = await linkSession(admin.body.email as string);
      expect(l.status, JSON.stringify(l.body)).toBe(200);
      const r = await enrolAndSignIn(page.page, { access_token: l.body.access_token as string, refresh_token: l.body.refresh_token as string });
      expect(r.registered.error).toBeNull();
      expect(r.signedIn.error).toBeNull();
      sysadminToken = r.signedIn.access_token!;
    } finally {
      await page.close();
    }
  });

  afterAll(async () => {
    await org?.cleanup();
    for (const id of authIds) await deleteAuthUser(id);
  });

  /** A-114's write-back under the secret key, as the Server Action makes it; the reply, not a throw. */
  function linkStore(storeId: string, authId: string) {
    const s = local();
    return rest("/rpc/auth_user_link", s.secretKey, {
      method: "POST",
      schema: "app",
      headers: { apikey: s.secretKey },
      body: { p_kind: "store", p_row_id: storeId, p_auth_user_id: authId, p_request_id: randomUUID() },
    });
  }
  function correct(storeId: string, email: string) {
    return rest("/rpc/store_account_email_set", sysadminToken, {
      method: "POST",
      schema: "app",
      body: { p_actor_user_id: sysadminId, p_request_id: randomUUID(), p_store_id: storeId, p_store_account_email: email },
    });
  }

  /**
   * One unlinked Store; the blocker holds its row; the `first` act is started and
   * seen waiting, then the second; the blocker commits when both wait.
   */
  async function race(first: "correct" | "link", position: number) {
    const run = runId();
    const storeId = randomUUID();
    const wrong = `wrong-${run}@wx.test`;
    const right = `right-${run}@wx.test`;
    exec(`insert into public.stores (id, org_id, trading_name, store_account_email, position)
          values ('${storeId}', '${org.orgId}', 'Race ${run}', '${wrong}', ${position});`);
    const authId = await createAuthUser(`store-${run}@wx.test`);
    authIds.push(authId);
    const both = `${waitingSql("store_account_email_set", self)} >= 1 and ${waitingSql("auth_user_link", self)} >= 1`;
    const b = await holding(storeId, `o01_33_${first}_${run}`, both, "stores");
    let corrected!: Awaited<ReturnType<typeof rest>>;
    let linked!: Awaited<ReturnType<typeof rest>>;
    try {
      if (first === "correct") {
        const c = correct(storeId, right);
        await until("store_account_email_set to wait on the Store's row", b, () => waiting("store_account_email_set", b) === 1);
        const l = linkStore(storeId, authId);
        const [rc, rl, rb] = await Promise.all([c, l, b.done]);
        corrected = rc;
        linked = rl;
        expect(rb.status, `blocker: ${rb.out}`).toBe(0);
      } else {
        const l = linkStore(storeId, authId);
        await until("auth_user_link to wait on the Store's row", b, () => waiting("auth_user_link", b) === 1);
        const c = correct(storeId, right);
        const [rl, rc, rb] = await Promise.all([l, c, b.done]);
        corrected = rc;
        linked = rl;
        expect(rb.status, `blocker: ${rb.out}`).toBe(0);
      }
    } finally {
      await b.stop();
    }
    const row = read<{ store_account_email: string; auth_user_id: string | null; actions: string[] }>(
      `select s.store_account_email, s.auth_user_id,
              (select coalesce(array_agg(e ->> 'action' order by n), '{}') from jsonb_array_elements(s.log) with ordinality x(e, n)) as actions
         from public.stores s where s.id = '${storeId}'`,
    )[0]!;
    console.log(`O-01 row 33 race (${first} first): store_account_email_set -> ${corrected.status} ${JSON.stringify(corrected.body)}`);
    console.log(`O-01 row 33 race (${first} first): auth_user_link -> ${linked.status} ${JSON.stringify(linked.body)}`);
    console.log(`O-01 row 33 race (${first} first): after ${JSON.stringify(row)}`);
    return { corrected, linked, row, authId, wrong, right, storeId };
  }

  it("A-159 — whichever commits first, the other sees it: corrected then linked, or linked and the correction refused linked", async () => {
    expect(sysadminToken, "the System Administrator signed in").toBeDefined();
    for (const [first, position] of [["correct", 3], ["link", 4]] as const) {
      const r = await race(first, position);
      // The link always lands: auth_user_link refuses only a Store already linked.
      expect(r.linked.status).toBe(200);
      expect(r.row.auth_user_id).toBe(r.authId);
      if (r.corrected.status === 200) {
        // The correction committed first; the link then saw an unlinked Store.
        expect(r.corrected.body).toEqual({ store_id: r.storeId, store_account_email: r.right });
        expect(r.row.store_account_email).toBe(r.right);
        expect(r.row.actions).toEqual(["store_account_email_set", "auth_user_linked"]);
      } else {
        // The link committed first; the correction saw it and wrote nothing.
        expect(r.corrected.status).toBe(400);
        expect(r.corrected.body).toMatchObject({ code: "WX409", message: "invalid_state", details: "linked" });
        expect(r.row.store_account_email).toBe(r.wrong);
        expect(r.row.actions).toEqual(["auth_user_linked"]);
      }
    }
  });
});
