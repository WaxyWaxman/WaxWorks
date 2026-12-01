// The seeded principals A-170's setup signs in, and where it keeps them.
//
// A later spec takes one with `test.use(signedInAs("owner"))`. Shared storage
// state is unsafe for a spec that ends or changes a session — a store account
// reset, a deactivation or demotion, a Store pick — so such a spec makes its own
// principal through the product or signs in on its own (A-170 consequence 4).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SavedCredential } from "./passkey";

export const PRINCIPALS = [
  "store",
  "owner",
  "manager",
  "sysadmin",
  // A-173 (3), M1-seed-3: the read-only multi-Store and multi-Organization shapes.
  "store2",
  "owner2",
  "manager2",
  "otherStore",
  "otherOwner",
  "otherManager",
] as const;
export type Principal = (typeof PRINCIPALS)[number];

/** How a principal signs in and what its session carries. */
export type Kind = "store" | "owner" | "manager" | "sysadmin";
export const KIND: Record<Principal, Kind> = {
  store: "store",
  owner: "owner",
  manager: "manager",
  sysadmin: "sysadmin",
  store2: "store",
  owner2: "owner",
  manager2: "manager",
  otherStore: "store",
  otherOwner: "owner",
  otherManager: "manager",
};

/** e2e/.auth/ — git-ignored (A-170). Storage state, the passkey credentials and the store password. */
export const AUTH_DIR = join(__dirname, "..", ".auth");

/** The saved Playwright storage state for a principal. */
export const storageStatePath = (p: Principal): string => join(AUTH_DIR, `${p}.state.json`);

/** For `test.use(...)`: the principal's saved session. */
export const signedInAs = (p: Principal): { storageState: string } => ({ storageState: storageStatePath(p) });

/** What the setup exports per principal, beside the storage state. */
export type Saved =
  | { kind: "store"; email: string; authUserId: string; password: string }
  | { kind: "passkey"; email: string; authUserId: string; credential: SavedCredential };

const savedPath = (p: Principal) => join(AUTH_DIR, `${p}.json`);

export function readSaved(p: Principal): Saved | null {
  const f = savedPath(p);
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, "utf8")) as Saved;
}

export function writeSaved(p: Principal, saved: Saved): void {
  mkdirSync(AUTH_DIR, { recursive: true });
  writeFileSync(savedPath(p), `${JSON.stringify(saved, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
}
