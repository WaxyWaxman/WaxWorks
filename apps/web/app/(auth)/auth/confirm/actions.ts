"use server";
// A-117's passkey confirmation, a Server Action (A-91): the caller's session is
// verified with Supabase Auth from its cookies, the new passkey is listed under
// the service-role key, and only then is the enrolment recorded through
// auth_user_link — or, for a System Administrator, not at all (A-143). The
// service-role key is read in lib/supabase/service.ts and reaches no browser.
// A-166: the page sends the sub its link opened; a different verified sub is
// not_enrolment.
import { claimsFrom } from "@/lib/auth/claims";
import { confirmEnrolment, type EnrolmentResult } from "@/lib/enrolment/confirm";
import { createRequestSupabase } from "@/lib/supabase/server";
import { countPasskeys, serviceWaxClient } from "@/lib/supabase/service";

export async function confirmPasskey(expectedSub: string): Promise<EnrolmentResult> {
  // A-166 (4): the browser's word for which Auth user it expects — it only narrows.
  if (typeof expectedSub !== "string" || expectedSub.length === 0) return { ok: false, reason: "not_enrolment" };
  const supabase = await createRequestSupabase();
  const { data, error } = await supabase.auth.getClaims();
  const claims = error || !data ? null : claimsFrom(data.claims as unknown as Record<string, unknown>);
  return confirmEnrolment({ expectedSub, claims, listPasskeys: countPasskeys, wax: serviceWaxClient() });
}
