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
// A-169: a write-back that refuses or fails after this action created or
// invited an Auth user deletes that Auth user under the service role, so no
// orphan holds the address and the row stays re-sendable (or, for a Store,
// the reset creates its account, O-01 d15).
//
// Results are plain data: a Server Action's thrown error does not reach the
// browser intact, so a refusal is returned as its key and detail (conventions
// §5) and the screen words it.
import {
  auth_user_link, ContractError, organization_create, store_account_reset, store_create, user_add, user_invite_resend, user_reset_request,
  type OrganizationCreateInput, type StoreAccountResetInput, type StoreCreateInput, type UserAddInput, type UserInviteResendInput,
  type UserResetRequestInput, type WaxClient,
} from "@waxworks/contracts";
import type { ActionLog, AdminResult, AuthAdminPort } from "@/lib/auth/admin-port";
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
 * consequence): `failed` — no usable link went and the row is re-sendable
 * (A-169 included); `unusable` — Auth already holds the address.
 */
export type Sent = "sent" | "failed" | "unusable";

/** What became of a store account: as Sent, and for a reset `not_signed_out` — the password changed, the sign-out did not happen (A-168 (a)). */
export type StoreAccount = "created" | "failed" | "unusable";

/** Auth already holds the address (O-01 d14; the open question of one email in two Organizations). */
const EMAIL_EXISTS = "email_exists";

async function attempt<T>(call: () => Promise<T>): Promise<{ ok: true; value: T } | Refused> {
  try {
    return { ok: true, value: await call() };
  } catch (e) {
    return { ok: false, refusal: keyedRefusal(e) };
  }
}

/**
 * The write-back (A-114). On a refusal or a failure the Auth user just made is
 * deleted (A-169); each failure is logged by act, step and class.
 */
async function linkOrDelete(d: ActionDeps, act: string, kind: "user" | "store", rowId: string, authUserId: string): Promise<boolean> {
  try {
    await auth_user_link(d.service, { p_kind: kind, p_row_id: rowId, p_auth_user_id: authUserId });
    return true;
  } catch (e) {
    const key = e instanceof ContractError ? (e.detail ? `${e.key}/${e.detail}` : e.key) : "rpc_failed";
    d.log.failed({ act, step: "link", error_class: key });
    const gone = await d.auth.deleteUser(authUserId);
    if (!gone.ok) d.log.failed({ act, step: "cleanup", error_class: gone.errorClass });
    return false;
  }
}

/** An Auth call that makes an Auth user, then the write-back: the shared tail of every create and invite path. */
async function makeAndLink(
  d: ActionDeps, act: string, kind: "user" | "store", rowId: string,
  make: () => Promise<AdminResult<{ authUserId: string }>>,
): Promise<"linked" | "failed" | "unusable"> {
  const r = await make();
  if (!r.ok) {
    d.log.failed({ act, step: "auth", error_class: r.errorClass });
    return r.errorClass === EMAIL_EXISTS ? "unusable" : "failed";
  }
  return (await linkOrDelete(d, act, kind, rowId, r.authUserId)) ? "linked" : "failed";
}

/** A person's invite: Supabase's invite to a new Auth user, linked to the row. */
async function inviteAndLink(d: ActionDeps, act: string, rowId: string, email: string): Promise<Sent> {
  const r = await makeAndLink(d, act, "user", rowId, () => d.auth.invite(email));
  return r === "linked" ? "sent" : r;
}

/** A store account: the Auth user with the password the Owner typed, linked to the Store (O-01 d3, d15). */
async function createAndLinkStore(d: ActionDeps, act: string, storeId: string, email: string, password: string): Promise<StoreAccount> {
  const r = await makeAndLink(d, act, "store", storeId, () => d.auth.createUser(email, password));
  return r === "linked" ? "created" : r;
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
 * address it returns. Where Auth already holds the address the answer is
 * `unusable` and nothing else is sent (sr-talbot's interim, 2026-11-29): the
 * contract returns no `auth_user_id`, so nothing could check that the holder
 * is this row's.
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
    d.log.failed({ act: "store_account_reset", step: "auth", error_class: set.errorClass });
    return { ok: true, account: "failed" };
  }
  const out = await d.auth.signOutEverywhere(email, password);
  if (!out.ok) {
    d.log.failed({ act: "store_account_reset", step: "auth", error_class: out.errorClass });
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
