// A wrapper's refusal, read the one way every screen reads it: the contract's
// key and detail, or null when the error is not a ContractError at all (a fault
// the screen words as "could not be …"). Each screen keeps its own wording.
import { ContractError, REFUSALS, type RefusalKey } from "@waxworks/contracts";

export interface Refusal {
  key: string;
  detail: string | undefined;
}

export function refusalOf(e: unknown): Refusal | null {
  return e instanceof ContractError ? { key: e.key, detail: e.detail } : null;
}

/**
 * A refusal as plain data — what a Server Action returns, since a thrown error
 * does not reach the browser intact (conventions §5) — and what a screen holds
 * after a wrapper call. The key is a contract's refusal key, or `rpc_failed`
 * for anything that is not a designed refusal.
 */
export interface KeyedRefusal {
  key: RefusalKey | "rpc_failed";
  detail: string | null;
}

/** The one mapper: error → key and detail, falling back to `rpc_failed`. */
export function keyedRefusal(e: unknown): KeyedRefusal {
  if (e instanceof ContractError && Object.hasOwn(REFUSALS, e.key)) return { key: e.key as RefusalKey, detail: e.detail ?? null };
  return { key: "rpc_failed", detail: null };
}
