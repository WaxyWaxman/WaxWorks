// A test's Organization, built through the in-memory fake's own functions
// (A-98) — the composition root of a test. Store A holds the people decision
// 19's and 22's examples name; Store B holds one person A must never resolve
// (E-01 d25).
import {
  organization_create, store_create, terminal_register, user_add, user_assign, user_correct, user_set_pin,
} from "@waxworks/contracts";
import { createFakeClient, type FakeClient, type FakeSession } from "@waxworks/contracts/fake";
import type { Claims } from "@/lib/auth/claims";

const SYSADMIN = "00000000-0000-4000-8000-0000000000aa";

export interface World {
  fake: FakeClient;
  org_id: string;
  storeA: string;
  storeB: string;
  owner: string;
  people: Record<"MM" | "JD" | "RD" | "RDX" | "Y" | "YM" | "BB", string>;
  /** Till 1 at Store A, registered by JD. */
  terminalA: string;
  /** The Owner's personal session over the same state. */
  ownerClient: FakeClient;
  /** Store A's store session, on Till 1. */
  storeClient: FakeClient;
  storeClaims: Claims;
  ownerClaims: Claims;
}

export const personal = (user_id: string) => ({ p_actor_user_id: user_id, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null });

export function storeSession(org_id: string, store_id: string): FakeSession {
  return { principal: "store", org_id, store_id, user_id: null, terminal_id: null };
}

export function personSession(org_id: string, user_id: string, store_id: string | null): FakeSession {
  return { principal: "person", org_id, store_id, user_id, terminal_id: null };
}

export async function makeWorld(options: { now?: () => Date } = {}): Promise<World> {
  const fake = createFakeClient({
    session: { principal: "sysadmin", org_id: null, store_id: null, user_id: null, terminal_id: null, auth_uid: SYSADMIN },
    sysadmins: [{ auth_user_id: SYSADMIN, name: "Sys Admin" }],
    ...(options.now ? { now: options.now } : {}),
  });
  const { org_id, owner_user_id: owner } = await organization_create(fake, {
    p_actor_user_id: SYSADMIN, p_name: "Hot Wax Records", p_owner_name: "Olive Owner", p_owner_email: "olive@wx.test",
  });
  const ownerClient = fake.withSession(personSession(org_id, owner, null));
  const h = personal(owner);
  const { store_id: storeA } = await store_create(ownerClient, { ...h, p_trading_name: "Hot Wax", p_store_account_email: "a@wx.test" });
  const { store_id: storeB } = await store_create(ownerClient, { ...h, p_trading_name: "Cold Wax", p_store_account_email: "b@wx.test" });
  await user_correct(ownerClient, { ...h, p_user_id: owner, p_initials: "OO" });
  await user_set_pin(ownerClient, { ...h, p_user_id: owner, p_pin: "9999" });
  await user_assign(ownerClient, { ...h, p_user_id: owner, p_store_id: storeA });

  const add = async (name: string, initials: string, role: "employee" | "manager", stores: string[], pin: string | null = null) =>
    (await user_add(ownerClient, {
      ...h, p_display_name: name, p_initials: initials, p_role: role,
      p_email: role === "employee" ? null : `${initials.toLowerCase()}@wx.test`, p_store_ids: stores, p_pin: pin,
    })).user_id;

  const people = {
    MM: await add("Mara Manager", "MM", "manager", [storeA], "1234"),
    JD: await add("Jo Doe", "JD", "employee", [storeA]),
    RD: await add("Remy Delacroix", "RD", "employee", [storeA]),
    RDX: await add("Rex Dunn-Xavier", "RDX", "employee", [storeA]),
    Y: await add("Yara", "Y", "employee", [storeA]),
    YM: await add("Yves Martin", "YM", "employee", [storeA]),
    BB: await add("Bea Bright", "BB", "employee", [storeB]),
  };
  const storeClient = fake.withSession(storeSession(org_id, storeA));
  const { terminal_id: terminalA } = await terminal_register(storeClient, { p_actor_initials: "JD", p_name: "Till 1" });

  return {
    fake, org_id, storeA, storeB, owner, people, terminalA, ownerClient, storeClient,
    storeClaims: { principal: "store", org_id, store_id: storeA, user_id: null, sub: "store-a-auth", session_id: "store-a-session" },
    ownerClaims: { principal: "person", org_id, store_id: null, user_id: owner, sub: "owner-auth", session_id: "owner-session" },
  };
}

/** A WaxClient that records each call before passing it to the fake. */
export function recording(client: FakeClient) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  return {
    calls,
    client: {
      async rpc(fn: string, args: Record<string, unknown>) {
        calls.push({ fn, args });
        return client.rpc(fn, args);
      },
    },
  };
}
