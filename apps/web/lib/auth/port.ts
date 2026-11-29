// The screens' seam to Supabase Auth. Auth is not a definer function (A-91), so
// it does not go through a WaxClient; it goes through this, built once at the
// composition root over supabase-js (./supabase-port.ts) and replaced by a fake
// in tests — the same by-construction choice A-98 makes for the WaxClient.
import type { Claims } from "./claims";

/**
 * Why a sign-in did not open a session. `refused` is a wrong credential, an
 * unknown account or a closed Store — one wording on screen (the prototype's
 * sign-in). `no_principal` is the access-token hook issuing no token (A-122,
 * A-125, A-130, A-131): an Employee, a deactivated person, a link outside its
 * window. `unreachable` is the network.
 */
export type AuthFailure = "refused" | "no_principal" | "unreachable";

export type AuthResult = { ok: true } | { ok: false; reason: AuthFailure };

/** The kinds of emailed link the accept page verifies (A-116, runbook). */
export const LINK_TYPES = ["invite", "recovery", "magiclink", "email"] as const;
export type LinkType = (typeof LINK_TYPES)[number];

/** A-166: a registration answers the new passkey's id, so the page can delete it if it landed on another account. */
export type RegisterResult = { ok: true; passkeyId: string } | { ok: false; reason: AuthFailure };

export type AuthEvent = "signed_in" | "signed_out" | "refreshed";

export interface AuthPort {
  /** E-01 d24, A-130: the store account's email and password — the one way a store session opens. */
  signInWithPassword(email: string, password: string): Promise<AuthResult>;
  /** E-01 d33: a Manager's or Owner's personal session — a passkey, nothing else. */
  signInWithPasskey(): Promise<AuthResult>;
  /** A-117: on an enrolment session, create the passkey — for whichever session the browser holds when it runs (A-166). */
  registerPasskey(): Promise<RegisterResult>;
  /** A-166: delete a passkey by id, through the session the browser holds now. */
  deletePasskey(passkeyId: string): Promise<AuthResult>;
  /** E-01 d35, A-116: verify an emailed link's token_hash on the product's own origin. */
  verifyLink(tokenHash: string, type: LinkType): Promise<AuthResult>;
  /** A new token — after a Store pick, so the hook copies it into the claims (E-01 d27, A-87). */
  refresh(): Promise<AuthResult>;
  /** `local` forgets this browser's session only; `global` (the default) ends it at Auth. */
  signOut(scope?: "local" | "global"): Promise<void>;
  /** The claims of the session this browser holds, or null. */
  claims(): Promise<Claims | null>;
  /** Session changes, including a refresh Auth refused — which arrives as `signed_out` (A-122). */
  subscribe(listener: (event: AuthEvent) => void): () => void;
}
