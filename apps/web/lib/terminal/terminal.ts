// A terminal is a browser session on a device (E-01 d2): two browsers on one
// machine are two terminals. It keeps a name of its own — "Till 1" — for its
// drawer and receipts, minted once by terminal_register (A-87, A-113) and kept
// in this browser's storage for the Store whose store session it holds.
import { terminal_register, type WaxClient } from "@waxworks/contracts";

export interface TerminalStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface Terminal {
  terminal_id: string;
  name: string;
}

const key = (store_id: string) => `waxworks.terminal.${store_id}`;

export function readTerminal(storage: TerminalStorage, store_id: string): Terminal | null {
  const raw = storage.get(key(store_id));
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as Partial<Terminal>;
    return typeof t.terminal_id === "string" && typeof t.name === "string" ? { terminal_id: t.terminal_id, name: t.name } : null;
  } catch {
    return null;
  }
}

/** Names this browser as a terminal of the Store, once; the person standing at it is resolved by their initials (A-113). */
export async function registerTerminal(
  wax: WaxClient,
  storage: TerminalStorage,
  store_id: string,
  input: { initials: string; name: string },
): Promise<Terminal> {
  const held = readTerminal(storage, store_id);
  if (held) return held;
  const { terminal_id } = await terminal_register(wax, { p_actor_initials: input.initials, p_name: input.name });
  const t: Terminal = { terminal_id, name: input.name.trim() };
  storage.set(key(store_id), JSON.stringify(t));
  return t;
}

/** The browser's localStorage, per profile — so a second browser is a second terminal (E-01 d2). */
export function browserStorage(): TerminalStorage {
  return {
    get: (k) => (typeof window === "undefined" ? null : window.localStorage.getItem(k)),
    set: (k, v) => {
      if (typeof window !== "undefined") window.localStorage.setItem(k, v);
    },
  };
}
