// The test composition root (A-98): a test states its WaxClient, AuthPort,
// Reader and storage, and renders under them.
import type { ReactElement, ReactNode } from "react";
import { render } from "@testing-library/react";
import type { WaxClient } from "@waxworks/contracts";
import { DepsProvider, type Deps } from "@/lib/wax/deps";
import { StaffSessionsProvider } from "@/components/shell/staff-sessions";
import type { FakeClient } from "@waxworks/contracts/fake";
import type { Me, Person, PinHeld, Reader, StoreIdentity } from "@/lib/wax/reader";
import type { TerminalStorage } from "@/lib/terminal/terminal";
import { createFakeAuth, type FakeAuth } from "./fake-auth";

export function memoryStorage(seed: Record<string, string> = {}): TerminalStorage & { data: Record<string, string> } {
  const data = { ...seed };
  return {
    data,
    get: (k) => data[k] ?? null,
    set: (k, v) => {
      data[k] = v;
    },
  };
}

export interface StubReaderInit {
  lapseSeconds?: number | null;
  me?: Me | null;
  pinHeld?: PinHeld;
}

export function stubReader(init: StubReaderInit = {}): Reader & { lapseReads: number } {
  const r = {
    lapseReads: 0,
    async lapseSeconds() {
      r.lapseReads++;
      return init.lapseSeconds === undefined ? null : init.lapseSeconds;
    },
    async me() {
      return init.me ?? null;
    },
    async pinHeld() {
      return init.pinHeld === undefined ? true : init.pinHeld;
    },
    async people(): Promise<Person[]> {
      return [];
    },
    async stores(): Promise<StoreIdentity[]> {
      return [];
    },
  };
  return r;
}

/**
 * A Reader over the fake's state, reading as row security would for the
 * client's session: the Organization's people (users, store_assignments:
 * org_isolation) and the Store in session only (stores: store_isolation).
 */
export function fakeReader(client: FakeClient): Reader {
  const session = () => client.session;
  return {
    ...stubReader({ lapseSeconds: 300 }),
    async me(user_id) {
      const u = client.inspect().users.find((x) => x.user_id === user_id && x.org_id === session()?.org_id);
      return u ? { user_id: u.user_id, display_name: u.display_name, role: u.role, initials: u.initials, store_count: u.store_ids.length } : null;
    },
    async people() {
      return client.inspect().users.filter((u) => u.org_id === session()?.org_id).map((u) => ({
        user_id: u.user_id, display_name: u.display_name, initials: u.initials, role: u.role, email: u.email,
        active: u.active, store_ids: [...u.store_ids], enrolled: u.passkey_enrolled_at !== null, linked: u.auth_user_id !== null,
      }));
    },
    async stores() {
      const s = session();
      return client.inspect().stores.filter((x) => x.org_id === s?.org_id && x.store_id === s?.store_id).map((x) => ({
        store_id: x.store_id, trading_name: x.trading_name, store_number: x.store_number, position: x.position, store_account_email: x.store_account_email,
      }));
    },
  };
}

export function makeDeps(partial: { wax: WaxClient; auth?: FakeAuth; reader?: Reader; storage?: TerminalStorage }): Deps & { auth: FakeAuth } {
  return {
    wax: partial.wax,
    auth: partial.auth ?? createFakeAuth(),
    reader: partial.reader ?? stubReader(),
    storage: partial.storage ?? memoryStorage(),
  };
}

/** Renders under the deps as app/providers.tsx does; `rerender` keeps the same providers, as the root layout persists across route groups. */
export function renderWith(deps: Deps, ui: ReactElement) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DepsProvider deps={deps}>
      <StaffSessionsProvider>{children}</StaffSessionsProvider>
    </DepsProvider>
  );
  return render(ui, { wrapper });
}
