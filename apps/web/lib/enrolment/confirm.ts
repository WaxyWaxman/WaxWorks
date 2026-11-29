// E-01 d37 with A-117: after the passkey is created on the enrolment session,
// the server confirms it with Supabase — the person's passkeys, listed under
// the service-role key — and only then records the enrolment through
// auth_user_link (kind `passkey`), which sets users.passkey_enrolled_at.
// A-166: and only for the Auth user the page's link opened.
//
// A System Administrator's enrolment session carries no user_id (S-01 d13,
// A-147): their enrolment is a runbook fact and the write-back is not called
// (A-143).
//
// Pure of I/O: the Server Action (app/(auth)/auth/confirm/actions.ts) supplies
// the verified claims, the passkey listing and the service-role WaxClient.
import { auth_user_link, ContractError, type WaxClient } from "@waxworks/contracts";
import type { Claims } from "@/lib/auth/claims";

export type EnrolmentResult = { ok: true } | { ok: false; reason: "not_enrolment" | "no_passkey" | "link_refused" | "unreachable" };

export interface EnrolmentDeps {
  /**
   * The Auth user the accept page's link opened, as the page sends it (A-166).
   * It only narrows: the write-back still uses the verified claims (A-117).
   */
  expectedSub: string;
  /** The caller's claims, verified with Supabase Auth by the action — never taken from the browser's word. */
  claims: Claims | null;
  /** How many passkeys Supabase Auth holds for this Auth user (GET /admin/users/{id}/passkeys, A-117). */
  listPasskeys(authUserId: string): Promise<number>;
  /** A WaxClient on the service role — the only caller auth_user_link admits (A-113, A-118). */
  wax: WaxClient;
}

export async function confirmEnrolment({ expectedSub, claims, listPasskeys, wax }: EnrolmentDeps): Promise<EnrolmentResult> {
  if (!claims || claims.principal !== "enrolment" || !claims.sub || claims.sub !== expectedSub) return { ok: false, reason: "not_enrolment" };
  let count: number;
  try {
    count = await listPasskeys(claims.sub);
  } catch {
    return { ok: false, reason: "unreachable" };
  }
  if (count < 1) return { ok: false, reason: "no_passkey" };
  if (!claims.user_id) return { ok: true }; // A-143: a System Administrator's — no write-back
  try {
    await auth_user_link(wax, { p_kind: "passkey", p_row_id: claims.user_id, p_auth_user_id: claims.sub });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof ContractError && e.key !== "rpc_failed" ? "link_refused" : "unreachable" };
  }
}
