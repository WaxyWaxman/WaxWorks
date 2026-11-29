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
// Results are plain data: a Server Action's thrown error does not reach the
// browser intact, so a refusal is returned as its key and detail (conventions
// §5) and the screen words it.
import {
  auth_user_link, ContractError, organization_create, store_account_reset, store_create, user_add, user_invite_resend, user_reset_request,
  type OrganizationCreateInput, type StoreAccountResetInput, type StoreCreateInput, type UserAddInput, type UserInviteResendInput,
  type UserResetRequestInput, type WaxClient,
} from "@waxworks/contracts";
import type { ActionLog, AuthAdminPort } from "@/lib/auth/admin-port";

export interface ActionDeps {
  /** The caller's own session: the definer function reads its claims (A-87). */
  wax: WaxClient;
  /** The service role — auth_user_link alone (A-114). */
  service: WaxClient;
  auth: AuthAdminPort;
  log: ActionLog;
}

export interface Refusal {
  key: string;
  detail: string | null;
}

export type Refused = { ok: false; refusal: Refusal };

/** What became of an invite or a link after the function committed (A-91's accepted consequence). */
export type Sent = "sent" | "failed" | "unusable";

/** Auth already holds the address (O-01 d14; the open question of one email in two Organizations). */
const EMAIL_EXISTS = "email_exists";

function refused(e: unknown): Refused {
  if (e instanceof ContractError) return { ok: false, refusal: { key: e.key, detail: e.detail ?? null } };
  return { ok: false, refusal: { key: "rpc_failed", detail: null } };
}

async function attempt<T>(call: () => Promise<T>): Promise<{ ok: true; value: T } | Refused> {
  try {
    return { ok: true, value: await call() };
  } catch (e) {
    return refused(e);
  }
}

/** The write-back (A-114). A refusal here is logged by key and reported as not linked. */
async function link(d: ActionDeps, act: string, kind: "user" | "store", rowId: string, authUserId: string): Promise<boolean> {
  try {
    await auth_user_link(d.service, { p_kind: kind, p_row_id: rowId, p_auth_user_id: authUserId });
    return true;
  } catch (e) {
    const key = e instanceof ContractError ? (e.detail ? `${e.key}/${e.detail}` : e.key) : "rpc_failed";
    d.log.failed({ act, step: "link", error_class: key });
    return false;
  }
}

/** An invite to a new Auth user, linked to the row; `unusable` where Auth already holds the address. */
async function inviteAndLink(d: ActionDeps, act: string, rowId: string, email: string): Promise<Sent> {
  const r = await d.auth.invite(email);
  if (!r.ok) {
    d.log.failed({ act, step: "auth", error_class: r.errorClass });
    return r.errorClass === EMAIL_EXISTS ? "unusable" : "failed";
  }
  return (await link(d, act, "user", rowId, r.authUserId)) ? "sent" : "unusable";
}

// ── M-04: people ─────────────────────────────────────────────────────────────

/** M-04 d29, d36: Add — user_add; for a Manager or Owner the invite, then the write-back. */
export async function addPerson(d: ActionDeps, input: UserAddInput): Promise<{ ok: true; user_id: string; invite: "none" | Sent } | Refused> {
  const r = await attempt(() => user_add(d.wax, input));
  if (!r.ok) return r;
  if (!r.value.invite || !input.p_email) return { ok: true, user_id: r.value.user_id, invite: "none" };
  return { ok: true, user_id: r.value.user_id, invite: await inviteAndLink(d, "user_add", r.value.user_id, input.p_email) };
}

/** A-114, M-04 d38: Send reset — user_reset_request, then the re-enrolment link to the address it returns. */
export async function sendReset(d: ActionDeps, input: Omit<UserResetRequestInput, "p_manager_pin"> & { p_manager_pin?: string | null }): Promise<{ ok: true; sent: boolean } | Refused> {
  const r = await attempt(() => user_reset_request(d.wax, { p_manager_pin: null, ...input }));
  if (!r.ok) return r;
  const sent = await d.auth.sendRecovery(r.value.email);
  if (!sent.ok) d.log.failed({ act: "user_reset_request", step: "auth", error_class: sent.errorClass });
  return { ok: true, sent: sent.ok };
}

/**
 * A-114, M-04 d33: Re-send invite — user_invite_resend, then the invite. Where
 * Auth already holds the address (the first invite was opened and no passkey
 * made, or it was linked), Supabase's invite refuses a second one, so the link
 * goes as a re-enrolment link: the same accept page and the same window the
 * function just opened (A-131).
 */
export async function resendInvite(d: ActionDeps, input: Omit<UserInviteResendInput, "p_manager_pin"> & { p_manager_pin?: string | null }): Promise<{ ok: true; invite: Sent } | Refused> {
  const r = await attempt(() => user_invite_resend(d.wax, { p_manager_pin: null, ...input }));
  if (!r.ok) return r;
  const invited = await d.auth.invite(r.value.email);
  if (invited.ok) {
    return { ok: true, invite: (await link(d, "user_invite_resend", "user", r.value.user_id, invited.authUserId)) ? "sent" : "unusable" };
  }
  if (invited.errorClass !== EMAIL_EXISTS) {
    d.log.failed({ act: "user_invite_resend", step: "auth", error_class: invited.errorClass });
    return { ok: true, invite: "failed" };
  }
  const again = await d.auth.sendRecovery(r.value.email);
  if (!again.ok) d.log.failed({ act: "user_invite_resend", step: "auth", error_class: again.errorClass });
  return { ok: true, invite: again.ok ? "sent" : "failed" };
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
 */
export async function createStore(d: ActionDeps, input: StoreCreateInput & { password: string }): Promise<{ ok: true; store: CreatedStore; account: "created" | "failed" | "unusable" } | Refused> {
  const { password, ...call } = input;
  const r = await attempt(() => store_create(d.wax, call));
  if (!r.ok) return r;
  const store: CreatedStore = { store_id: r.value.store_id, store_number: r.value.store_number, position: r.value.position, trading_name: call.p_trading_name.trim() };
  const made = await d.auth.createUser(call.p_store_account_email, password);
  if (!made.ok) {
    d.log.failed({ act: "store_create", step: "auth", error_class: made.errorClass });
    return { ok: true, store, account: made.errorClass === EMAIL_EXISTS ? "unusable" : "failed" };
  }
  return { ok: true, store, account: (await link(d, "store_create", "store", store.store_id, made.authUserId)) ? "created" : "failed" };
}

/**
 * O-01 d3, d6, d15: the store account reset — store_account_reset; on a linked
 * account the new password and every session signed out (the kill switch); on
 * a Store with no account, the account is created and linked.
 */
export async function resetStoreAccount(d: ActionDeps, input: StoreAccountResetInput & { password: string }): Promise<{ ok: true; account: "reset" | "created" | "failed" | "unusable" } | Refused> {
  const { password, ...call } = input;
  const r = await attempt(() => store_account_reset(d.wax, call));
  if (!r.ok) return r;
  const { store_id, store_account_email: email, auth_user_id } = r.value;
  if (auth_user_id === null) {
    const made = await d.auth.createUser(email, password);
    if (!made.ok) {
      d.log.failed({ act: "store_account_reset", step: "auth", error_class: made.errorClass });
      return { ok: true, account: made.errorClass === EMAIL_EXISTS ? "unusable" : "failed" };
    }
    return { ok: true, account: (await link(d, "store_account_reset", "store", store_id, made.authUserId)) ? "created" : "failed" };
  }
  const set = await d.auth.setPassword(auth_user_id, password);
  if (!set.ok) {
    d.log.failed({ act: "store_account_reset", step: "auth", error_class: set.errorClass });
    return { ok: true, account: "failed" };
  }
  const out = await d.auth.signOutEverywhere(email, password);
  if (!out.ok) {
    d.log.failed({ act: "store_account_reset", step: "auth", error_class: out.errorClass });
    return { ok: true, account: "failed" };
  }
  return { ok: true, account: "reset" };
}

// ── S-01: Organizations ──────────────────────────────────────────────────────

/** S-01 d2, d5: Create Organization — organization_create, then the first Owner's invite, then the write-back. */
export async function createOrganization(d: ActionDeps, input: OrganizationCreateInput): Promise<{ ok: true; org_id: string; owner_user_id: string; invite: Sent } | Refused> {
  const r = await attempt(() => organization_create(d.wax, input));
  if (!r.ok) return r;
  const invite = await inviteAndLink(d, "organization_create", r.value.owner_user_id, input.p_owner_email);
  return { ok: true, org_id: r.value.org_id, owner_user_id: r.value.owner_user_id, invite };
}
