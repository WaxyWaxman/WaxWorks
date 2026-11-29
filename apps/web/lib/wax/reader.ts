// Reads (conventions §4): straight from the client to row-secured tables, never
// a write. The real one is ./supabase-reader.ts; tests pass their own.
import type { Role } from "@/lib/session/actor";

/** The session holder as their own row reads (users; A-122's live check is the database's). */
export interface Me {
  user_id: string;
  display_name: string;
  role: Role;
  initials: string | null;
  /** How many Stores they are assigned to — an Owner with none has nothing cleared (E-01 d41). */
  store_count: number;
}

/**
 * Whether the session holder holds a PIN. `null` is *unknown*: no table a
 * session may read says so — `user_pins` is granted to nobody (§5, A-118) and
 * no contract reports it. See the order's row 26 (Blocked).
 */
export type PinHeld = boolean | null;

export interface Reader {
  /** store_settings.session_lapse_seconds for the Store (A-50, A-88, M-06 d45); null when no row is readable. */
  lapseSeconds(store_id: string): Promise<number | null>;
  /** The personal session's holder. */
  me(user_id: string): Promise<Me | null>;
  /** E-01 d41: whether the holder holds a PIN — unknown today (null). */
  pinHeld(user_id: string): Promise<PinHeld>;
}
