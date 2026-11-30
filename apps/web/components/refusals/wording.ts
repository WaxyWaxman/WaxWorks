// The identity screens' words for each refusal (conventions §5): the Users
// area (M-04), Create Store and the Stores list (O-01) and Create Organization
// (S-01). A screen branches on the key and its detail, never on text, and the
// words live here, once, so every act answers the same refusal the same way.
import type { Refusal, Sent } from "@/lib/auth-acts/actions";

export type Act =
  | "add" | "deactivate" | "assign" | "unassign" | "setPin" | "sendReset" | "resendInvite"
  | "createStore" | "resetStore" | "createOrganization";

/** Which session the screen is on: a till (store) or a phone or laptop (person). */
export type Session = "store" | "person";

/** A-91 not all-or-nothing: a Server Action call that rejected may or may not have committed. */
export const UNCONFIRMED = "Could not confirm — check the list before trying again.";

/** The refusals that mean the crossing no longer opens the area (A-140, E-01 d26): the line asks again. */
export function endsCrossing(r: Refusal): boolean {
  return r.key === "pin_refused" || r.key === "pin_line_closed" || (r.key === "role_refused" && r.detail !== "person");
}

/**
 * Words a refusal and, where the crossing no longer opens the area, re-locks
 * the line with that text (A-140). Null once re-locked: the area is gone.
 */
export function answerOrRelock(
  crossing: { relock(notice: string): boolean }, act: Act, r: Refusal, subject?: string, session?: Session,
): string | null {
  const text = wording(act, r, subject, session);
  return endsCrossing(r) && crossing.relock(`${text} Cross the manager-only line again.`) ? null : text;
}

/**
 * A rejected Create Organization (finding 46): `(admin)` has no list to check
 * at M1, and a retry would make a second Organization, so the advice is not to.
 */
export const UNCONFIRMED_ORGANIZATION = "Could not confirm. Do not try again: ask a project owner to check whether the Organization was created.";

/**
 * A store account the action could not confirm (A-169 (3), or a failed
 * deletion; finding 58): an Auth user may hold the address with no Store
 * holding it, so a reset would meet `email_exists`. WaxWorks clears it by
 * address under the runbook first.
 */
export function storeAccountUnconfirmed(tradingName: string): string {
  return `${tradingName}'s store account could not be confirmed. Do not reset it yet: WaxWorks must clear it first.`;
}

/**
 * What a Re-send invite came to (A-114, A-169; `unusable` sends nothing else,
 * sr-talbot's interim answer, recorded in plan.md). On a linked row `unusable`
 * means Auth holds the address confirmed — the invite was accepted, no passkey
 * enrolled — so the answer points at Send reset (finding 53).
 */
export function resendText(invite: Sent, subject = "This person", linked = false): { kind: "status" | "alert"; text: string } {
  if (invite === "sent") return { kind: "status", text: "The invite was sent again." };
  if (invite === "unusable") {
    return { kind: "alert", text: linked ? `${subject} has already accepted an invite, so another cannot be sent. Use Send reset instead.` : "That email address cannot be used for an invite." };
  }
  return { kind: "alert", text: "The invite email did not go. Try again." };
}

/** S-01 d2: Create Organization's refusals — a System Administrator's act, worded for one. */
function organizationWording(r: Refusal): string {
  switch (r.key) {
    case "role_refused":
    case "actor_mismatch":
      return "Only an active System Administrator can create an Organization.";
    case "invalid_input":
    case "email_required":
      return "Check the fields: the Organization's name, the first Owner's name and a valid email are needed.";
    default:
      return "The Organization was not created. Try again.";
  }
}

export function wording(act: Act, r: Refusal | null, subject = "This person", session: Session = "person"): string {
  if (!r) return "That could not be done. Try again.";
  if (act === "createOrganization") return organizationWording(r);
  switch (r.key) {
    case "role_refused":
      // M-04 d51, d58: a PIN-setting act, or an Add of a Manager or Owner, at the till.
      if (r.detail === "person") return "That needs a personal session: sign in as yourself on a phone or laptop.";
      return r.detail === "manager" ? "Only a Manager or an Owner can do that." : "Only an Owner can do that.";
    case "pin_refused":
      return "The PIN that opened this area no longer opens it.";
    case "pin_line_closed":
      return "The manager-only line is closed.";
    case "initials_clash":
      // M-04 d13, d27: initials are not secret, and a clash names its holder.
      return `Those initials are held at that Store by ${r.detail ?? "someone else"}.`;
    case "pin_clash":
      // M-04 d32: a PIN is a credential, and a clash names nobody. M-04 d51: a till
      // offers no Set PIN, so there the advice is a personal session.
      if (act !== "assign") return "That PIN is in use at this Store.";
      return session === "store"
        ? "Their PIN is in use at that Store. A different PIN is set on a personal session: sign in as yourself on a phone or laptop."
        : "Their PIN is in use at that Store. Set them a different PIN first.";
    case "pin_required":
      // M-04 d62: at Set PIN the refusal means the same digits a Manager set.
      if (act === "setPin") return "Choose a different PIN.";
      // M-04 d51: a till offers no Set PIN, so there the advice is a personal session.
      if (act === "assign") {
        return session === "store"
          ? "They need a PIN before they hold a Store. A PIN is set on a personal session: sign in as yourself on a phone or laptop."
          : "They need a PIN before they hold a Store. Set their PIN first.";
      }
      return "A Manager, or an Owner with a Store, needs a PIN.";
    case "email_required":
      return "A Manager or an Owner needs an email address: the invite goes there.";
    case "initials_required":
      return act === "assign" ? "They have no initials yet: initials come before a Store." : "Someone who holds a Store needs initials.";
    case "owner_floor":
      return `${subject} is the only active Owner. Make someone else an Owner first.`;
    case "not_found":
      return "That is not there any more. The list has been read again.";
    case "invalid_input":
      if (r.detail === "p_store_account_email") return "That email is already used inside your Organization — by one of its people or another Store.";
      return "Something is missing or malformed. Check the fields.";
    case "invalid_state":
      switch (r.detail) {
        case "inactive": return `${subject} is deactivated. Reactivate them first.`;
        case "no_store": return "An Employee or a Manager needs at least one Store.";
        case "last_store": return "That is their last Store. An Employee or a Manager keeps at least one.";
        case "employee_has_no_pin": return "Employees have no PIN.";
        case "employee": return "Employees get no emailed link.";
        case "enrolled": return `${subject} has already enrolled a passkey. Use Send reset instead.`;
        default: return "That cannot be done in this state.";
      }
    default:
      return "That could not be done. Try again.";
  }
}
