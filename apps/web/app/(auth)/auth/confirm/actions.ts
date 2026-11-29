"use server";
// A-117's passkey confirmation, a Server Action (A-91): the caller's session is
// verified with Supabase Auth from its cookies, the new passkey is listed under
// the service-role key, and only then is the enrolment recorded through
// auth_user_link — or, for a System Administrator, not at all (A-143). The
// service-role key is read in lib/supabase/service.ts and reaches no browser.
import { claimsFrom } from "@/lib/auth/claims";
import { confirmEnrolment, type EnrolmentResult } from "@/lib/enrolment/confirm";
import { createRequestSupabase } from "@/lib/supabase/server";
import { countPasskeys, serviceWaxClient } from "@/lib/supabase/service";

export async function confirmPasskey(): Promise<EnrolmentResult> {
  const supabase = await createRequestSupabase();
  const { data, error } = await supabase.auth.getClaims();
  const claims = error || !data ? null : claimsFrom(data.claims as unknown as Record<string, unknown>);
  return confirmEnrolment({ claims, listPasskeys: countPasskeys, wax: serviceWaxClient() });
}
