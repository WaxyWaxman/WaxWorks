// Reads (conventions §4): straight from the client to row-secured tables, never
// a write. The real one is ./supabase-reader.ts; tests pass their own.
import type { Actor, Role } from "@/lib/session/actor";

/** The session holder as their own row reads (users; A-122's live check is the database's). */
export interface Me extends Actor {
  /** How many Stores they are assigned to — an Owner with none has nothing cleared (E-01 d41). */
  store_count: number;
}

/**
 * Whether the session holder holds a PIN. `null` is *unknown*: no table a
 * session may read says so — `user_pins` is granted to nobody (§5, A-118) and
 * no contract reports it. See the order's row 26 (Blocked).
 */
export type PinHeld = boolean | null;

/** A person of the session's Organization, as users and store_assignments read (M-04 d16: always with their name). */
export interface Person {
  user_id: string;
  display_name: string;
  initials: string | null;
  role: Role;
  email: string | null;
  active: boolean;
  store_ids: string[];
  /** users.passkey_enrolled_at is set (A-117): Re-send invite is refused once it is. */
  enrolled: boolean;
  /** users.auth_user_id is set (A-114): an Auth user is linked, so a reset link can reach it. False means none is linked — usually no invite went, but an invite whose write-back failed twice (A-169 (3)) leaves the row unlinked though an email went. */
  linked: boolean;
}

/**
 * A Store as the session may read it. `stores` is store-dimensioned (§5): a
 * session reads the row of the Store in session only, so another Store's
 * identifiers are not readable here and arrive null.
 */
export interface StoreIdentity {
  store_id: string;
  trading_name: string;
  /** Seven digits (A-142); null where the row is not readable. */
  store_number: string | null;
  position: number | null;
  store_account_email: string | null;
}

export interface Reader {
  /** store_settings.session_lapse_seconds for the Store (A-50, A-88, M-06 d45); null when no row is readable. */
  lapseSeconds(store_id: string): Promise<number | null>;
  /** The personal session's holder. */
  me(user_id: string): Promise<Me | null>;
  /** E-01 d41: whether the holder holds a PIN — unknown today (null). */
  pinHeld(user_id: string): Promise<PinHeld>;
  /** The Organization's people with their Store assignments (users and store_assignments: org_isolation). */
  people(): Promise<Person[]>;
  /** The Stores whose rows the session may read (stores: store_isolation — the Store in session). */
  stores(): Promise<StoreIdentity[]>;
}
