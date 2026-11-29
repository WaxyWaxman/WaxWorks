// The test composition root (A-98): a test states its WaxClient, AuthPort,
// Reader and storage, and renders under them.
import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import type { WaxClient } from "@waxworks/contracts";
import { DepsProvider, type Deps } from "@/lib/wax/deps";
import type { Me, PinHeld, Reader } from "@/lib/wax/reader";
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
  };
  return r;
}

export function makeDeps(partial: { wax: WaxClient; auth?: FakeAuth; reader?: Reader; storage?: TerminalStorage }): Deps & { auth: FakeAuth } {
  return {
    wax: partial.wax,
    auth: partial.auth ?? createFakeAuth(),
    reader: partial.reader ?? stubReader(),
    storage: partial.storage ?? memoryStorage(),
  };
}

export function renderWith(deps: Deps, ui: ReactElement) {
  return render(<DepsProvider deps={deps}>{ui}</DepsProvider>);
}
