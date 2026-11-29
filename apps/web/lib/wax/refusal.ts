// A wrapper's refusal, read the one way every screen reads it: the contract's
// key and detail, or null when the error is not a ContractError at all (a fault
// the screen words as "could not be …"). Each screen keeps its own wording.
import { ContractError } from "@waxworks/contracts";

export interface Refusal {
  key: string;
  detail: string | undefined;
}

export function refusalOf(e: unknown): Refusal | null {
  return e instanceof ContractError ? { key: e.key, detail: e.detail } : null;
}
