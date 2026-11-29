// A test's AuthPort: records every call, answers as the test sets it, and can
// play the events Supabase Auth would (a refused refresh arrives as signed_out).
import type { Claims } from "@/lib/auth/claims";
import type { AuthEvent, AuthPort, AuthResult, LinkType, RegisterResult } from "@/lib/auth/port";

export interface FakeAuth extends AuthPort {
  calls: { method: string; args: unknown[] }[];
  /** The claims claims() reports. */
  current: Claims | null;
  /** What each method answers; default ok (registerPasskey: `{ ok: true, passkeyId: "passkey-1" }`). */
  answers: Partial<Record<"signInWithPassword" | "signInWithPasskey" | "verifyLink" | "refresh" | "deletePasskey", AuthResult>> & { registerPasskey?: RegisterResult };
  /**
   * Runs inside a method's call, before it answers — e.g. another tab switching
   * the stored session while the create prompt is open (A-166).
   */
  during: Partial<Record<"registerPasskey" | "deletePasskey" | "signInWithPasskey", () => void>>;
  /** Claims after a successful sign-in, verify or refresh. */
  next: Partial<Record<"signInWithPassword" | "signInWithPasskey" | "verifyLink" | "refresh", Claims>>;
  emit(event: AuthEvent): void;
  /** Auth refuses the refresh token (A-122: a demoted or deactivated person): the session is dropped and signed_out fires. */
  refuseRefresh(): void;
  methods(): string[];
}

export function claims(partial: Partial<Claims>): Claims {
  return { principal: null, org_id: null, store_id: null, user_id: null, sub: null, session_id: null, ...partial };
}

export function createFakeAuth(initial: Claims | null = null): FakeAuth {
  const listeners = new Set<(e: AuthEvent) => void>();
  const fake: FakeAuth = {
    calls: [],
    current: initial,
    answers: {},
    during: {},
    next: {},
    emit(event) {
      for (const l of [...listeners]) l(event);
    },
    refuseRefresh() {
      fake.current = null;
      fake.emit("signed_out");
    },
    methods() {
      return fake.calls.map((c) => c.method);
    },
    async signInWithPassword(email: string, password: string) {
      fake.calls.push({ method: "signInWithPassword", args: [email, password] });
      return settle("signInWithPassword", "signed_in");
    },
    async signInWithPasskey() {
      fake.calls.push({ method: "signInWithPasskey", args: [] });
      fake.during.signInWithPasskey?.();
      return settle("signInWithPasskey", "signed_in");
    },
    async registerPasskey() {
      fake.calls.push({ method: "registerPasskey", args: [] });
      fake.during.registerPasskey?.();
      return fake.answers.registerPasskey ?? { ok: true, passkeyId: "passkey-1" };
    },
    async deletePasskey(passkeyId: string) {
      fake.calls.push({ method: "deletePasskey", args: [passkeyId] });
      fake.during.deletePasskey?.();
      return fake.answers.deletePasskey ?? { ok: true };
    },
    async verifyLink(tokenHash: string, type: LinkType) {
      fake.calls.push({ method: "verifyLink", args: [tokenHash, type] });
      return settle("verifyLink", "signed_in");
    },
    async refresh() {
      fake.calls.push({ method: "refresh", args: [] });
      return settle("refresh", "refreshed");
    },
    async signOut(scope?: "local" | "global") {
      fake.calls.push({ method: "signOut", args: [scope] });
      fake.current = null;
      fake.emit("signed_out");
    },
    async claims() {
      return fake.current;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  function settle(method: "signInWithPassword" | "signInWithPasskey" | "verifyLink" | "refresh", event: AuthEvent): AuthResult {
    const answer = fake.answers[method] ?? { ok: true };
    if (answer.ok) {
      const n = fake.next[method];
      if (n) fake.current = n;
      fake.emit(event);
    }
    return answer;
  }

  return fake;
}
