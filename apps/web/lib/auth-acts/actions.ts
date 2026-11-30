// The Server Actions behind every Auth act (A-91, A-114), pure of I/O: the
// "use server" files under app/(auth)/actions/ supply the caller's WaxClient
// (its own session, so the definer function sees who is calling), the
// service-role WaxClient (the only caller auth_user_link admits, A-114), the
// Auth admin port and the operational log.
//
// The shape is A-91's, every time: the definer function first — it resolves
// the actor, applies the M / O / S gate, writes the row and its log; only on
// its success the Auth call; then the write-back through auth_user_link. A
// refused function means no Auth call. What is logged on a failure is the act,
// the step and the error class — never the link, a code, a password, a PIN or
// an address (A-93).
//
// A-169 (as revised 2026-11-29): an action deletes only an Auth user it has
// just created and no row holds — a store account whose first write-back is
// refused. After an invite nothing is deleted; a write-back failing with no
// refusal is retried once, then logged and answered failed.
//
// Results are plain data: a Server Action's thrown error does not reach the
// browser intact, so a refusal is returned as its key and detail (conventions
// §5) and the screen words it.
import {
  auth_user_link, ContractError, organization_create, store_account_reset, store_create, user_add, user_invite_resend, user_reset_request,
  type OrganizationCreateInput, type StoreAccountResetInput, type StoreCreateInput, type UserAddInput, type UserInviteResendInput,
  type UserResetRequestInput, type WaxClient,
} from "@waxworks/contracts";
import type { ActionLog, AuthAdminPort } from "@/lib/auth/admin-port";
import { keyedRefusal, type KeyedRefusal } from "@/lib/wax/refusal";

export interface ActionDeps {
  /** The caller's own session: the definer function reads its claims (A-87). */
  wax: WaxClient;
  /** The service role — auth_user_link alone (A-114). */
  service: WaxClient;
  auth: AuthAdminPort;
  log: ActionLog;
}

export type Refusal = KeyedRefusal;

export type Refused = { ok: false; refusal: Refusal };

/**
 * What became of an invite after the function committed (A-91's accepted
 * consequence): `failed` — the row is left unlinked and re-sendable, though an
 * email may have gone (the invite was sent and the write-back failed twice,
 * A-169 (3)); `unusable` — Auth holds the address confirmed, or for another row.
 */
export type Sent = "sent" | "failed" | "unusable";

/**
 * What became of a store account: created, or as Sent, or `unconfirmed` — an
 * Auth user may exist that no Store holds (A-169 (3), or a failed deletion),
 * which WaxWorks clears by address before a reset can work. A reset's own answers,
 * `reset` and `not_signed_out` (the password changed, the sign-out did not,
 * A-168 (a)), sit on `resetStoreAccount`'s return type.
 */
export type StoreAccount = "created" | "failed" | "unusable" | "unconfirmed";

/** Auth already holds the address (O-01 d14; the open question of one email in two Organizations). */
const EMAIL_EXISTS = "email_exists";

/** The write-back's refusal when the row already holds an Auth user (A-128). */
const LINKED = "invalid_state/linked";

async function attempt<T>(call: () => Promise<T>): Promise<{ ok: true; value: T } | Refused> {
  try {
    return { ok: true, value: await call() };
  } catch (e) {
    return { ok: false, refusal: keyedRefusal(e) };
  }
}

/**
 * What the write-back answered: linked; refused with a contract's refusal key
 * (`class` is key or key/detail); or failed with none (transport, a lost
 * response) on both tries.
 */
type Link = { ok: true } | { ok: false; refused: true; class: string; retried: boolean } | { ok: false; refused: false };

/**
 * The write-back (A-114), tried once more when it fails with no refusal key
 * (A-169 (3)): the first call may have committed with its answer lost, so the
 * retry's answer is reported with `retried` set and the caller deletes nothing.
 */
async function link(d: ActionDeps, kind: "user" | "store", rowId: string, authUserId: string): Promise<Link> {
  for (const retried of [false, true]) {
    try {
      await auth_user_link(d.service, { p_kind: kind, p_row_id: rowId, p_auth_user_id: authUserId });
      return { ok: true };
    } catch (e) {
      const r = keyedRefusal(e);
      if (r.key !== "rpc_failed") {
        const detail = e instanceof ContractError ? e.detail : undefined;
        return { ok: false, refused: true, class: detail ? `${r.key}/${detail}` : r.key, retried };
      }
    }
  }
  return { ok: false, refused: false };
}

/** Auth's refusal of the make step, logged by class: `unusable` where Auth already holds a confirmed address. */
function authRefused(d: ActionDeps, act: string, errorClass: string): "failed" | "unusable" {
  d.log.failed({ act, step: "auth", error_class: errorClass });
  return errorClass === EMAIL_EXISTS ? "unusable" : "failed";
}

/**
 * A person's invite, then the write-back. A-169 (1): nothing is ever deleted
 * here — an invite to an address whose Auth user exists unconfirmed returns
 * that user's id. `linked` means it is already the row's and the invite went to
 * it (sent); `auth_user_in_use` means another row holds it (unusable). The
 * contract returns no id with `linked`, so it is taken as the row's own without
 * comparing (A-169's accepted consequence).
 */
async function inviteAndLink(d: ActionDeps, act: string, rowId: string, email: string): Promise<Sent> {
  const made = await d.auth.invite(email);
  if (!made.ok) return authRefused(d, act, made.errorClass);
  const l = await link(d, "user", rowId, made.authUserId);
  if (l.ok) return "sent";
  if (!l.refused) {
    d.log.failed({ act, step: "link", error_class: "rpc_failed" });
    return "failed";
  }
  if (l.class === LINKED) return "sent";
  d.log.failed({ act, step: "link", error_class: l.class });
  return l.class === "invalid_state/auth_user_in_use" ? "unusable" : "failed";
}

/**
 * A store account: the Auth user with the password the Owner typed, then the
 * write-back (O-01 d3, d15).
 * - A-169 (2): createUser refuses an address Auth holds, so the id is new and
 *   no row holds it. Only a refusal of the **first** write-back deletes it:
 *   `failed`, and the reset creates the account. A failed deletion leaves an
 *   orphan: `unconfirmed`.
 * - A-169 (3), with its note (#324): after a write-back that failed with no
 *   refusal, nothing is deleted. A retry refused `linked` means the first call
 *   committed and its answer was lost, so the Store holds the new Auth user:
 *   `created`, the lost answer logged. Any other retry outcome is failing
 *   again: `unconfirmed`, an orphan the runbook clears by address before a
 *   reset can work (it would meet `email_exists`).
 */
async function createAndLinkStore(d: ActionDeps, act: string, storeId: string, email: string, password: string): Promise<StoreAccount> {
  const made = await d.auth.createUser(email, password);
  if (!made.ok) return authRefused(d, act, made.errorClass);
  const l = await link(d, "store", storeId, made.authUserId);
  if (l.ok) return "created";
  if (l.refused && !l.retried) {
    d.log.failed({ act, step: "link", error_class: l.class });
    const gone = await d.auth.deleteUser(made.authUserId);
    if (gone.ok) return "failed";
    d.log.failed({ act, step: "cleanup", error_class: gone.errorClass });
    return "unconfirmed";
  }
  if (l.refused && l.class === LINKED) {
    d.log.failed({ act, step: "link", error_class: "rpc_failed" });
    return "created";
  }
  d.log.failed({ act, step: "link", error_class: l.refused ? l.class : "rpc_failed" });
  return "unconfirmed";
}

// ── M-04: people ─────────────────────────────────────────────────────────────

/**
 * M-04 d29, d36: Add — user_add; for a Manager or Owner the invite, then the
 * write-back. user_add returns no email, so the invite goes to the address the
 * function just accepted (finding 14: the returned value where one exists).
 */
export async function addPerson(d: ActionDeps, input: UserAddInput): Promise<{ ok: true; user_id: string; invite: "none" | Sent } | Refused> {
  const r = await attempt(() => user_add(d.wax, input));
  if (!r.ok) return r;
  if (!r.value.invite || !input.p_email) return { ok: true, user_id: r.value.user_id, invite: "none" };
  return { ok: true, user_id: r.value.user_id, invite: await inviteAndLink(d, "user_add", r.value.user_id, input.p_email) };
}

/** A-114, M-04 d38: Send reset — user_reset_request, then the re-enrolment link to the address it returns. */
export async function sendReset(d: ActionDeps, input: UserResetRequestInput): Promise<{ ok: true; sent: boolean } | Refused> {
  const r = await attempt(() => user_reset_request(d.wax, input));
  if (!r.ok) return r;
  const sent = await d.auth.sendRecovery(r.value.email);
  if (!sent.ok) d.log.failed({ act: "user_reset_request", step: "auth", error_class: sent.errorClass });
  return { ok: true, sent: sent.ok };
}

/**
 * A-114, M-04 d33: Re-send invite — user_invite_resend, then the invite to the
 * address it returns. Auth holding the address unconfirmed re-sends to that
 * user: for the row's own (the write-back answers `linked`) the answer is
 * `sent`; for another row's, `unusable` (A-169 (1)). Auth holding it confirmed
 * answers `email_exists`: `unusable`, and nothing else is sent (sr-talbot's
 * interim, 2026-11-29, recorded in plan.md — no recovery-link fallback).
 */
export async function resendInvite(d: ActionDeps, input: UserInviteResendInput): Promise<{ ok: true; invite: Sent } | Refused> {
  const r = await attempt(() => user_invite_resend(d.wax, input));
  if (!r.ok) return r;
  return { ok: true, invite: await inviteAndLink(d, "user_invite_resend", r.value.user_id, r.value.email) };
}

// ── O-01: Stores ─────────────────────────────────────────────────────────────

export interface CreatedStore {
  store_id: string;
  store_number: string;
  position: number;
  trading_name: string;
}

/**
 * O-01 d2, d3, d14: Create Store — store_create with the email only (the
 * password never reaches a definer function, conventions §5), then the store
 * account's Auth user with the typed password, then the write-back. Auth's
 * refusal after the commit leaves the Store with no store account (O-01 d14).
 * store_create returns no email, so the account is made for the one it accepted.
 */
export async function createStore(d: ActionDeps, input: StoreCreateInput & { password: string }): Promise<{ ok: true; store: CreatedStore; account: StoreAccount } | Refused> {
  const { password, ...call } = input;
  const r = await attempt(() => store_create(d.wax, call));
  if (!r.ok) return r;
  const store: CreatedStore = { store_id: r.value.store_id, store_number: r.value.store_number, position: r.value.position, trading_name: call.p_trading_name.trim() };
  return { ok: true, store, account: await createAndLinkStore(d, "store_create", store.store_id, call.p_store_account_email, password) };
}

/**
 * O-01 d3, d6, d15: the store account reset — store_account_reset; on a linked
 * account the new password and every session signed out (the kill switch, by
 * A-168 (a)'s sign-in-then-global-sign-out); on a Store with no account, the
 * account is created and linked. A password changed whose sign-out failed is
 * its own answer, `not_signed_out`: a retry is safe.
 */
export async function resetStoreAccount(d: ActionDeps, input: StoreAccountResetInput & { password: string }): Promise<{ ok: true; account: "reset" | "not_signed_out" | StoreAccount } | Refused> {
  const { password, ...call } = input;
  const r = await attempt(() => store_account_reset(d.wax, call));
  if (!r.ok) return r;
  const { store_id, store_account_email: email, auth_user_id } = r.value;
  if (auth_user_id === null) return { ok: true, account: await createAndLinkStore(d, "store_account_reset", store_id, email, password) };
  const set = await d.auth.setPassword(auth_user_id, password);
  if (!set.ok) {
    d.log.failed({ act: "store_account_reset", step: "set_password", error_class: set.errorClass });
    return { ok: true, account: "failed" };
  }
  const out = await d.auth.signOutEverywhere(email, password);
  if (!out.ok) {
    d.log.failed({ act: "store_account_reset", step: "sign_out", error_class: out.errorClass });
    return { ok: true, account: "not_signed_out" };
  }
  return { ok: true, account: "reset" };
}

// ── S-01: Organizations ──────────────────────────────────────────────────────

/**
 * S-01 d2, d5: Create Organization — organization_create, then the first
 * Owner's invite, then the write-back. organization_create returns no email,
 * so the invite goes to the address it accepted.
 */
export async function createOrganization(d: ActionDeps, input: OrganizationCreateInput): Promise<{ ok: true; org_id: string; owner_user_id: string; invite: Sent } | Refused> {
  const r = await attempt(() => organization_create(d.wax, input));
  if (!r.ok) return r;
  const invite = await inviteAndLink(d, "organization_create", r.value.owner_user_id, input.p_owner_email);
  return { ok: true, org_id: r.value.org_id, owner_user_id: r.value.owner_user_id, invite };
}
