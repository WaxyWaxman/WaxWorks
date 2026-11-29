// E-01 d17 with M-04 d15 as corrected by d18: a deactivation is enforced at the
// write path, and the shell drops the staff session when it next re-resolves
// its actor. Re-resolution asks actor_resolve the same question the prompt did.
import { actor_resolve, ContractError, type WaxClient } from "@waxworks/contracts";
import type { Actor } from "./actor";

/**
 * `kept` — the initials still name this person here. `dropped` — they name
 * nobody (deactivated, unassigned) or somebody else (released and reused, M-04
 * d16): the session is no longer this person's. `unknown` — the call failed for
 * another reason; a fault is not a refusal, so the session is left as it is.
 */
export type Reresolution = "kept" | "dropped" | "unknown";

export async function reresolve(wax: WaxClient, terminalId: string, actor: Actor): Promise<Reresolution> {
  if (!actor.initials) return "unknown";
  try {
    const r = await actor_resolve(wax, { p_initials: actor.initials, p_terminal_id: terminalId });
    return r.user_id === actor.user_id ? "kept" : "dropped";
  } catch (e) {
    return e instanceof ContractError && e.key === "not_found" ? "dropped" : "unknown";
  }
}
