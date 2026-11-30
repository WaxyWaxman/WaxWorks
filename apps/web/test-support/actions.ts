// The Server Actions as a test composes them (A-98): the same cores the
// "use server" files call, bound to the fake — the caller's client, the
// service role over the same state — a fake Auth admin port and a spy log.
import type { WaxClient } from "@waxworks/contracts";
import type { FakeClient } from "@waxworks/contracts/fake";
import { addPerson, createOrganization, createStore, resendInvite, resetStoreAccount, sendReset, type ActionDeps } from "@/lib/auth-acts/actions";
import { createFakeAuthAdmin, spyLog, type FakeAuthAdmin } from "./fake-auth-admin";

const SERVICE = { principal: "service" as const, org_id: null, store_id: null, user_id: null, terminal_id: null };

/** `wrapService` lets a test stand between the action and auth_user_link (A-169 (3): a lost answer). */
export function testActions(caller: WaxClient, state: FakeClient, auth: FakeAuthAdmin = createFakeAuthAdmin(), wrapService: (s: WaxClient) => WaxClient = (s) => s) {
  const log = spyLog();
  const d: ActionDeps = { wax: caller, service: wrapService(state.withSession(SERVICE)), auth, log };
  return {
    auth,
    log,
    people: {
      add: (i: Parameters<typeof addPerson>[1]) => addPerson(d, i),
      sendReset: (i: Parameters<typeof sendReset>[1]) => sendReset(d, i),
      resendInvite: (i: Parameters<typeof resendInvite>[1]) => resendInvite(d, i),
    },
    stores: {
      create: (i: Parameters<typeof createStore>[1]) => createStore(d, i),
      reset: (i: Parameters<typeof resetStoreAccount>[1]) => resetStoreAccount(d, i),
    },
    organizations: {
      create: (i: Parameters<typeof createOrganization>[1]) => createOrganization(d, i),
    },
  };
}
