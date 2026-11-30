// M-04-U-M1's integration halves, against local Supabase (`supabase start`,
// A-126): the order's Server Action cores (lib/auth-acts/actions.ts) over the real
// WaxClient under the caller's own session, the service role's auth_user_link,
// and the real Auth admin API through lib/supabase/service.ts's port. Fixtures
// are tests/auth's; each run its own Organization, cleaned up after.
//
// The service-role key is the local stack's (`supabase status`), handed to the
// port's seam — no file here names the key's variable (tests/secrets.test.ts).
//
// Finding 11: the row 2 cases go through the real "use server" entry
// (app/(auth)/actions/people.ts) and its composition root (deps.ts): the
// request's cookies — written by @supabase/ssr's own sign-in into a jar that
// stands in for next/headers — become the caller's WaxClient, exactly as a
// browser's request would. An Employee's Add makes no Auth call and no
// write-back, so the service role is never reached there.
// Run: `pnpm --filter @waxworks/web test:integration`.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { ContractError, user_set_pin, type WaxClient } from "@waxworks/contracts";
import { createSupabaseWaxClient } from "@waxworks/contracts/supabase";
import { authCall, createAuthUser, deleteAuthUser, exec, linkSession, local, read, runId } from "../../../tests/auth/harness";
import { makeOrg, type Org } from "../../../tests/auth/fixtures";
import { enrolAndSignIn, passkeyPage } from "../../../tests/auth/browser";
import { addPerson, createOrganization, createStore, resetStoreAccount, sendReset, type ActionDeps } from "@/lib/auth-acts/actions";
import type { AuthAdminPort } from "@/lib/auth/admin-port";
import { createSupabaseAuthPort } from "@/lib/auth/supabase-port";
import { authAdminOver } from "@/lib/supabase/service";
import { personalHeader } from "@/lib/session/personal-header";
import { ACCEPT } from "@/lib/routes";
import { addPersonAction } from "@/app/(auth)/actions/people";

/** The request a Server Action sees: its cookies and headers (next/headers), held here. */
const request = vi.hoisted(() => {
  const jar = new Map<string, string>();
  return {
    jar,
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      set: (name: string, value: string) => (value ? jar.set(name, value) : jar.delete(name)),
    },
  };
});
vi.mock("next/headers", () => ({
  cookies: async () => request.cookies,
  headers: async () => new Headers({ origin: "http://127.0.0.1:3000" }),
}));

/** Fills the jar the way the browser's client would: @supabase/ssr's own session cookies. */
async function sessionCookies(sign: (c: SupabaseClient) => Promise<{ error: unknown }>) {
  const s = local();
  request.jar.clear();
  const c = createServerClient(s.url, s.publishableKey, {
    cookies: { getAll: request.cookies.getAll, setAll: (list) => { for (const x of list) request.cookies.set(x.name, x.value); } },
  });
  expect((await sign(c)).error).toBeNull();
  expect(request.jar.size).toBeGreaterThan(0);
}

const opts ={ auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

function browser() {
  const s = local();
  const supabase = createClient(s.url, s.publishableKey, opts);
  return { supabase, auth: createSupabaseAuthPort(supabase), wax: createSupabaseWaxClient(supabase) };
}

/** The port, its calls recorded by method — what the action did with Auth, in order. */
function recordedPort(): AuthAdminPort & { methods: string[] } {
  const s = local();
  const port = authAdminOver(() => createClient(s.url, s.secretKey, opts), () => ({ url: s.url, publishableKey: s.publishableKey }), `http://127.0.0.1:3000${ACCEPT}`);
  const methods: string[] = [];
  const rec = <K extends keyof AuthAdminPort>(k: K) => ((...a: unknown[]) => {
    methods.push(k);
    return (port[k] as (...x: unknown[]) => unknown)(...a);
  }) as AuthAdminPort[K];
  return {
    methods, invite: rec("invite"), sendRecovery: rec("sendRecovery"), createUser: rec("createUser"),
    setPassword: rec("setPassword"), signOutEverywhere: rec("signOutEverywhere"), deleteUser: rec("deleteUser"),
  };
}

function deps(wax: WaxClient) {
  const s = local();
  const auth = recordedPort();
  const failures: unknown[] = [];
  const d: ActionDeps = { wax, service: createSupabaseWaxClient(createClient(s.url, s.secretKey, opts)), auth, log: { failed: (e) => void failures.push(e) } };
  return { d, auth, failures };
}

/** A personal session's WaxClient from a passkey ceremony on a link's session (E-01 d37). */
async function passkeySession(email: string): Promise<{ supabase: SupabaseClient; wax: WaxClient }> {
  const l = await linkSession(email);
  expect(l.status, JSON.stringify(l.body)).toBe(200);
  const page = await passkeyPage();
  try {
    const r = await enrolAndSignIn(page.page, { access_token: l.body.access_token as string, refresh_token: l.body.refresh_token as string });
    expect(r.registered.error).toBeNull();
    expect(r.signedIn.error).toBeNull();
    const b = browser();
    expect((await b.supabase.auth.setSession({ access_token: r.signedIn.access_token!, refresh_token: r.signedIn.refresh_token! })).error).toBeNull();
    return b;
  } finally {
    await page.close();
  }
}

/** A link's token_hash, as the email would carry it to the accept page (A-116). */
async function linkHash(email: string): Promise<string> {
  const r = await authCall("/admin/generate_link", { key: "secret", body: { type: "magiclink", email } });
  expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
  return (r.body.hashed_token ?? (r.body.properties as Record<string, unknown>).hashed_token) as string;
}

const entry = (table: "users" | "stores" | "organizations", id: string, action: string) =>
  read<{ e: Record<string, unknown> }>(`select e from public.${table} t, jsonb_array_elements(t.log) e where t.id = '${id}' and e ->> 'action' = '${action}'`).map((r) => r.e);

const run = runId();
let org: Org;
let owner: { supabase: SupabaseClient; wax: WaxClient };
let sysadmin: { supabase: SupabaseClient; wax: WaxClient };
const extraAuth: string[] = [];
let createdOrg: string | undefined;

beforeAll(async () => {
  org = await makeOrg(run, [
    { key: "owner", role: "owner", initials: "OO", stores: ["A", "B"], pin: "4321", selected: "A" },
    { key: "manager", role: "manager", initials: "MM", stores: ["A"], pin: "1234" },
    { key: "jo", role: "employee", initials: "JD", stores: ["A"] },
    { key: "mo", role: "manager", initials: "MO", stores: ["A"], pin: "2222" },
  ], [{ active: true }]);
  const s = local();
  process.env.NEXT_PUBLIC_SUPABASE_URL = s.url;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = s.publishableKey;
  owner = await passkeySession(org.people.owner!.email);
  const admin = await authCall(`/admin/users/${org.sysadmins[0]}`, { method: "GET", key: "secret" });
  sysadmin = await passkeySession(admin.body.email as string);
});

afterAll(async () => {
  if (org) {
    const linked = read<{ id: string | null }>(`
      select auth_user_id as id from public.users where org_id = '${org.orgId}'
      union select auth_user_id from public.stores where org_id = '${org.orgId}'`).map((r) => r.id).filter((x): x is string => x !== null);
    const fixture = new Set([org.storeAccount.authId, ...Object.values(org.people).map((p) => p.authId), ...org.sysadmins]);
    for (const id of new Set([...linked, ...extraAuth])) if (!fixture.has(id)) await deleteAuthUser(id).catch(() => undefined);
  }
  if (createdOrg) {
    const ids = read<{ id: string | null }>(`select auth_user_id as id from public.users where org_id = '${createdOrg}'`).map((r) => r.id).filter((x): x is string => x !== null);
    exec(`delete from public.users where org_id = '${createdOrg}'; delete from public.organizations where id = '${createdOrg}';`);
    for (const id of ids) await deleteAuthUser(id).catch(() => undefined);
  }
  await org?.cleanup();
});

describe("M-04 d31 — the name every log row carries is the person who crossed, from the PIN or from the session (row 2)", () => {
  it("M-04 d31 with A-91 (finding 11, 18) — a store session, through addPersonAction and deps.ts: JD's staff session acts, MM's PIN authorises; users.log tells them apart", async () => {
    await sessionCookies((c) => c.auth.signInWithPassword({ email: org.storeAccount.email, password: org.storeAccount.password }));
    const r = await addPersonAction({
      p_actor_user_id: org.people.jo!.id, p_actor_initials: "JD", p_terminal_id: org.terminalA, p_manager_pin: "1234",
      p_display_name: `Ivy ${run}`, p_initials: `IV`, p_role: "employee", p_email: null, p_store_ids: [org.storeA], p_pin: null,
    });
    console.log(`A-91 addPersonAction (store session cookies) -> ${JSON.stringify(r)}`);
    expect(r, JSON.stringify(r)).toEqual(expect.objectContaining({ ok: true, invite: "none" }));
    const [e] = entry("users", (r as { user_id: string }).user_id, "user_added");
    console.log(`M-04 d31 store session users.log: ${JSON.stringify(e)}`);
    expect(e).toEqual(expect.objectContaining({ actor_user_id: org.people.jo!.id, manager_user_id: org.people.manager!.id, terminal_id: org.terminalA, principal: "store" }));
  });

  it("M-04 d31 with A-91 (finding 11) — a personal session, through addPersonAction and deps.ts: the Owner's own session; users.log names the holder", async () => {
    const { data } = await owner.supabase.auth.getSession();
    await sessionCookies((c) => c.auth.setSession({ access_token: data.session!.access_token, refresh_token: data.session!.refresh_token }));
    const r = await addPersonAction({
      ...personalHeader(org.people.owner!.id), p_manager_pin: null,
      p_display_name: `Ike ${run}`, p_initials: "IK", p_role: "employee", p_email: null, p_store_ids: [org.storeB], p_pin: null,
    });
    console.log(`A-91 addPersonAction (personal session cookies) -> ${JSON.stringify(r)}`);
    expect(r, JSON.stringify(r)).toEqual(expect.objectContaining({ ok: true, invite: "none" }));
    const [e] = entry("users", (r as { user_id: string }).user_id, "user_added");
    console.log(`M-04 d31 personal session users.log (through the action): ${JSON.stringify(e)}`);
    expect(e).toEqual(expect.objectContaining({ actor_user_id: org.people.owner!.id, manager_user_id: org.people.owner!.id, terminal_id: null, principal: "person" }));
  });

  it("A-91 (finding 11) — no session cookies: the Server Action's function call is refused, nothing written", async () => {
    request.jar.clear();
    const r = await addPersonAction({
      ...personalHeader(org.people.owner!.id), p_manager_pin: null,
      p_display_name: `Nobody ${run}`, p_initials: "NB", p_role: "employee", p_email: null, p_store_ids: [org.storeA], p_pin: null,
    });
    console.log(`A-91 addPersonAction (no cookies) -> ${JSON.stringify(r)}`);
    expect(r.ok).toBe(false);
    expect(read(`select 1 from public.users where display_name = 'Nobody ${run}'`)).toEqual([]);
  });

  it("M-04 d31 with A-91 (row 7) — a personal session: an Owner adds a Manager; user_add, then the invite, then auth_user_link; users.log names the session holder", async () => {
    const { d, auth, failures } = deps(owner.wax);
    const email = `nina-${run}@wx.test`;
    const r = await addPerson(d, {
      ...personalHeader(org.people.owner!.id), p_manager_pin: null,
      p_display_name: `Nina ${run}`, p_initials: "NN", p_role: "manager", p_email: email, p_store_ids: [org.storeA], p_pin: "5678",
    });
    console.log(`A-91 addPerson (Manager) -> ${JSON.stringify(r)}; failures ${JSON.stringify(failures)}`);
    expect(r).toEqual(expect.objectContaining({ ok: true }));
    const id = (r as { user_id: string }).user_id;
    const [e] = entry("users", id, "user_added");
    console.log(`M-04 d31 personal session users.log: ${JSON.stringify(e)}`);
    expect(e).toEqual(expect.objectContaining({ actor_user_id: org.people.owner!.id, manager_user_id: org.people.owner!.id, terminal_id: null, principal: "person" }));
    expect(auth.methods).toEqual(["invite"]);
    expect(r).toEqual(expect.objectContaining({ invite: "sent" }));
    const linked = read<{ auth_user_id: string | null }>(`select auth_user_id from public.users where id = '${id}'`)[0]!.auth_user_id;
    expect(linked).not.toBeNull();
    // The invite's link opens E-01-U-M1's accept route: the token verifies to an enrolment session for this person.
    const b = browser();
    expect(await b.auth.verifyLink(await linkHash(email), "magiclink")).toEqual({ ok: true });
    expect(await b.auth.claims()).toEqual(expect.objectContaining({ principal: "enrolment", user_id: id }));
    await b.auth.signOut("local");
  });
});

describe("A-114 with M-04 d38 — Send reset: user_reset_request, then the Auth link (row 21)", () => {
  it("A-114 — the Owner sends the Manager a re-enrolment link; reset_link_sent is logged and the link opens the accept route", async () => {
    const { d, auth, failures } = deps(owner.wax);
    const r = await sendReset(d, { ...personalHeader(org.people.owner!.id), p_manager_pin: null, p_user_id: org.people.manager!.id });
    console.log(`A-114 sendReset -> ${JSON.stringify(r)}; failures ${JSON.stringify(failures)}`);
    expect(auth.methods).toEqual(["sendRecovery"]);
    expect(r).toEqual({ ok: true, sent: true });
    expect(entry("users", org.people.manager!.id, "reset_link_sent").length).toBe(1);
    const b = browser();
    expect(await b.auth.verifyLink(await linkHash(org.people.manager!.email), "magiclink")).toEqual({ ok: true });
    expect(await b.auth.claims()).toEqual(expect.objectContaining({ principal: "enrolment", user_id: org.people.manager!.id }));
    await b.auth.signOut("local");
  });
});

describe("A-119 with A-121 — a returned pin_clash reads through the contract as a raised one (row 25)", () => {
  it("A-119 — Set PIN on a second Manager (MO) to MM's PIN at Store A: refused pin_clash, and pin_clash_refused committed on MO's users.log", async () => {
    let refusal: ContractError | undefined;
    try {
      await user_set_pin(owner.wax, { ...personalHeader(org.people.owner!.id), p_manager_pin: null, p_user_id: org.people.mo!.id, p_pin: "1234" });
    } catch (e) {
      if (e instanceof ContractError) refusal = e;
      else throw e;
    }
    console.log(`A-119 user_set_pin clash -> ${JSON.stringify({ key: refusal?.key, detail: refusal?.detail ?? null })}`);
    expect(refusal?.key).toBe("pin_clash");
    const logged = entry("users", org.people.mo!.id, "pin_clash_refused");
    console.log(`A-121 committed users.log: ${JSON.stringify(logged)}`);
    expect(logged).toEqual([expect.objectContaining({ actor_user_id: org.people.owner!.id, store_id: org.storeA })]);
    expect(JSON.stringify(logged)).not.toContain("1234");
  });
});

describe("O-01 d2, d3, d16 — Create Store: store_create with the email only, then the Auth user, then auth_user_link (rows 29, 32)", () => {
  it("O-01 d3 — the Store is created, its store account signs in, the password is in no log; O-01 d16's two log rows", async () => {
    const { d, auth, failures } = deps(owner.wax);
    const email = `store-c-${run}@wx.test`;
    const password = `pw-${run}-Create-9`;
    const r = await createStore(d, { ...personalHeader(org.people.owner!.id), p_manager_pin: null, p_trading_name: `Store C ${run}`, p_store_account_email: email, password });
    console.log(`O-01 createStore -> ${JSON.stringify(r)}; failures ${JSON.stringify(failures)}`);
    expect(r).toEqual(expect.objectContaining({ ok: true, account: "created" }));
    expect(auth.methods).toEqual(["createUser"]);
    const id = (r as { store: { store_id: string } }).store.store_id;
    const b = browser();
    expect((await b.auth.signInWithPassword(email, password)).ok).toBe(true);
    expect(await b.auth.claims()).toEqual(expect.objectContaining({ principal: "store", store_id: id, org_id: org.orgId }));
    await b.auth.signOut("local");
    const onStore = entry("stores", id, "store_created");
    const onOrg = read<{ e: Record<string, unknown> }>(`select e from public.organizations o, jsonb_array_elements(o.log) e where o.id = '${org.orgId}' and e ->> 'action' = 'store_created'`).map((x) => x.e);
    console.log(`O-01 d16 stores.log: ${JSON.stringify(onStore)}`);
    console.log(`O-01 d16 organizations.log: ${JSON.stringify(onOrg)}`);
    expect(onStore.length).toBe(1);
    expect(onOrg.filter((e) => JSON.stringify(e).includes(id)).length).toBe(1);
    const logs = read<{ t: string }>(`select coalesce((select log::text from public.stores where id = '${id}'), '') || coalesce((select log::text from public.organizations where id = '${org.orgId}'), '') as t`)[0]!.t;
    expect(logs).not.toContain(password);
  });

  it("O-01 d14 — an email Auth already holds: the Store exists unlinked, and the action says the account is unusable (row 30)", async () => {
    const held = `held-${run}@wx.test`;
    extraAuth.push(await createAuthUser(held, `held-${run}-pw`));
    const { d, auth, failures } = deps(owner.wax);
    const r = await createStore(d, { ...personalHeader(org.people.owner!.id), p_manager_pin: null, p_trading_name: `Store D ${run}`, p_store_account_email: held, password: `pw-${run}-Held-9` });
    console.log(`O-01 d14 createStore (Auth-held email) -> ${JSON.stringify(r)}; failures ${JSON.stringify(failures)}`);
    expect(auth.methods).toEqual(["createUser"]);
    expect(r).toEqual(expect.objectContaining({ ok: true, account: "unusable" }));
    const id = (r as { store: { store_id: string } }).store.store_id;
    expect(read<{ auth_user_id: string | null }>(`select auth_user_id from public.stores where id = '${id}'`)[0]!.auth_user_id).toBeNull();
  });
});

describe("O-01 d3, d6 — the store account reset signs out every terminal of that Store at once (row 31)", () => {
  it("O-01 d6 — two signed-in store sessions of Store A both lose their session after a reset; the new password signs in", async () => {
    const t1 = browser();
    const t2 = browser();
    expect((await t1.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).ok).toBe(true);
    expect((await t2.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).ok).toBe(true);
    const { d, auth, failures } = deps(owner.wax);
    const password = `pw-${run}-Reset-9`;
    const r = await resetStoreAccount(d, { ...personalHeader(org.people.owner!.id), p_manager_pin: null, p_store_id: org.storeA, password });
    console.log(`O-01 resetStoreAccount -> ${JSON.stringify(r)}; failures ${JSON.stringify(failures)}`);
    expect(r).toEqual({ ok: true, account: "reset" });
    expect(auth.methods).toEqual(["setPassword", "signOutEverywhere"]);
    expect((await t1.auth.refresh()).ok).toBe(false);
    expect((await t2.auth.refresh()).ok).toBe(false);
    const t3 = browser();
    expect((await t3.auth.signInWithPassword(org.storeAccount.email, org.storeAccount.password)).ok).toBe(false);
    expect((await t3.auth.signInWithPassword(org.storeAccount.email, password)).ok).toBe(true);
    await t3.auth.signOut("local");
  });
});

describe("S-01 d2 with A-91 — Create Organization under a sysadmin session (row 36, S-01-T2)", () => {
  it("S-01 d2 — organization_create, then the invite, then auth_user_link: an Organization and an invited Owner with no Store; the link opens the accept route", async () => {
    const { d, auth, failures } = deps(sysadmin.wax);
    const email = `s01-owner-${run}@wx.test`;
    const r = await createOrganization(d, { p_actor_user_id: org.sysadmins[0]!, p_name: `Spin City ${run}`, p_owner_name: "Pat Owner", p_owner_email: email });
    console.log(`S-01 createOrganization -> ${JSON.stringify(r)}; failures ${JSON.stringify(failures)}`);
    expect(r).toEqual(expect.objectContaining({ ok: true }));
    const { org_id, owner_user_id } = r as { org_id: string; owner_user_id: string };
    createdOrg = org_id;
    expect(auth.methods).toEqual(["invite"]);
    expect(r).toEqual(expect.objectContaining({ invite: "sent" }));
    const row = read<{ role: string; initials: string | null; stores: number; linked: boolean }>(`
      select role, initials, (select count(*)::int from public.store_assignments a where a.user_id = u.id) as stores, auth_user_id is not null as linked
      from public.users u where id = '${owner_user_id}'`)[0];
    console.log(`S-01 d2 Owner row: ${JSON.stringify(row)}`);
    expect(row).toEqual({ role: "owner", initials: null, stores: 0, linked: true });
    const b = browser();
    expect(await b.auth.verifyLink(await linkHash(email), "magiclink")).toEqual({ ok: true });
    expect(await b.auth.claims()).toEqual(expect.objectContaining({ principal: "enrolment", user_id: owner_user_id }));
    await b.auth.signOut("local");
  });
});
