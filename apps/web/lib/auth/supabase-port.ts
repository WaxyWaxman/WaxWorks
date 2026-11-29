// The real AuthPort, over supabase-js. Built once at the composition root.
import type { SupabaseClient } from "@supabase/supabase-js";
import { claimsFromAccessToken, type Claims } from "./claims";
import type { AuthEvent, AuthFailure, AuthPort, AuthResult, LinkType, RegisterResult } from "./port";

/** An Auth error or a WebAuthn one (a cancelled ceremony has no HTTP status). */
type ErrorLike = { message: string; status?: number | undefined; name?: string };

/**
 * How an Auth error reads on screen. The access-token hook's refusals arrive as
 * HTTP 403 with its message: `no_principal` (A-125, A-130, A-131) or, for an
 * Employee or a deactivated person, `role_refused` (A-122) — both mean the hook
 * issued no token.
 */
export function failureOf(error: ErrorLike): AuthFailure {
  if (error.message === "no_principal" || error.message === "role_refused") return "no_principal";
  if (error.name === "AuthRetryableFetchError" || error.status === 0) return "unreachable";
  return "refused";
}

const result = (error: ErrorLike | null): AuthResult =>
  error ? { ok: false, reason: failureOf(error) } : { ok: true };

export function createSupabaseAuthPort(supabase: SupabaseClient): AuthPort {
  return {
    async signInWithPassword(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return result(error);
    },
    async signInWithPasskey() {
      const { error } = await supabase.auth.signInWithPasskey();
      return result(error);
    },
    async registerPasskey(): Promise<RegisterResult> {
      const { data, error } = await supabase.auth.registerPasskey();
      if (error) return { ok: false, reason: failureOf(error) };
      return { ok: true, passkeyId: data.id };
    },
    async deletePasskey(passkeyId: string) {
      const { error } = await supabase.auth.passkey.delete({ passkeyId });
      return result(error);
    },
    async verifyLink(tokenHash: string, type: LinkType) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
      return result(error);
    },
    async refresh() {
      const { error } = await supabase.auth.refreshSession();
      return result(error);
    },
    async signOut(scope = "global") {
      await supabase.auth.signOut({ scope });
    },
    async claims(): Promise<Claims | null> {
      const { data } = await supabase.auth.getSession();
      return data.session ? claimsFromAccessToken(data.session.access_token) : null;
    },
    subscribe(listener: (e: AuthEvent) => void) {
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || !session) listener("signed_out");
        else if (event === "SIGNED_IN") listener("signed_in");
        else if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") listener("refreshed");
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
