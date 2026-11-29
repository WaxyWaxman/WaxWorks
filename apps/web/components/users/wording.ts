// The user-administration screens' words for each refusal (conventions §5):
// the screen branches on the key and its detail, never on text, and words them
// here, once, so Add, Assign and Set PIN answer the same refusal the same way.
import type { Refusal } from "@/lib/admin/actions";

export type Act = "add" | "deactivate" | "assign" | "unassign" | "setPin" | "sendReset" | "resendInvite" | "createStore" | "resetStore";

/** The refusals that mean the crossing no longer opens the area (A-140, E-01 d26): the line asks again. */
export function endsCrossing(r: Refusal): boolean {
  return r.key === "pin_refused" || r.key === "pin_line_closed" || (r.key === "role_refused" && r.detail !== "person");
}

export function wording(act: Act, r: Refusal | null, subject = "This person"): string {
  if (!r) return "That could not be done. Try again.";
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
      // M-04 d32: a PIN is a credential, and a clash names nobody.
      return act === "assign" ? "Their PIN is in use at that Store. Set them a different PIN first." : "That PIN is in use at this Store.";
    case "pin_required":
      // M-04 d62: at Set PIN the refusal means the same digits a Manager set.
      if (act === "setPin") return "Choose a different PIN.";
      if (act === "assign") return "They need a PIN before they hold a Store. Set their PIN first.";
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
