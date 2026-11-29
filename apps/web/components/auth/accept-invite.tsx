"use client";
// Accepting an invitation (E-01 steps 8–11, d35, d37; A-116, A-117, A-131).
//
// The link lands here, on the product's own origin (A-116, runbook). Its
// token_hash is verified; the session it opens is an enrolment session, which
// can create a passkey and nothing else (d37, A-117). The person creates one,
// the server confirms it with Supabase and records it (the `confirm` Server
// Action), and the person is then signed in with the passkey they just made —
// two prompts, by design (d37's accepted consequence).
//
// A link that has expired or been used — or one the hook refuses because its
// window has closed (A-131) — opens a page that says so and points at a
// re-send (step 11). Nothing is half-created: the person's row already exists.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDeps } from "@/lib/wax/deps";
import type { LinkType } from "@/lib/auth/port";
import type { EnrolmentResult } from "@/lib/enrolment/confirm";
import { HOME } from "@/lib/routes";

type Step = "verifying" | "create" | "unreachable" | "dead";

export function AcceptInvite({ tokenHash, type, confirm }: {
  tokenHash: string | null;
  type: LinkType;
  /** The Server Action: confirms the passkey with Supabase and calls auth_user_link (A-117, A-91). */
  confirm(): Promise<EnrolmentResult>;
}) {
  const { auth } = useDeps();
  const router = useRouter();
  const [step, setStep] = useState<Step>(tokenHash ? "verifying" : "dead");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const verified = useRef(false);

  useEffect(() => {
    if (!tokenHash || verified.current) return;
    verified.current = true; // a link's token is single-use: verify it once, even under strict mode
    void auth.verifyLink(tokenHash, type).then((r) => {
      setStep(r.ok ? "create" : r.reason === "unreachable" ? "unreachable" : "dead");
    });
  }, [auth, tokenHash, type]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const reg = await auth.registerPasskey();
      if (!reg.ok) {
        setError("The passkey was not created. Try again.");
        return;
      }
      const confirmed = await confirm();
      if (!confirmed.ok) {
        setError("The passkey could not be confirmed. Try again.");
        return;
      }
      // E-01 d37: the link's session ends here; the passkey opens the personal session.
      await auth.signOut("local");
      const signIn = await auth.signInWithPasskey();
      if (!signIn.ok) {
        setError("Your passkey is saved, but it did not sign you in. Sign in as yourself with it.");
        return;
      }
      router.replace(HOME);
    } finally {
      setBusy(false);
    }
  };

  if (step === "dead") return <DeadLink />;
  if (step === "verifying") return <p className="p-4 text-sm text-muted-foreground">Checking your link…</p>;
  if (step === "unreachable") return <p role="alert" className="p-4 text-sm">The link could not be checked: the server did not answer. Reload this page to try again.</p>;
  return (
    <main className="mx-auto mt-16 flex w-96 flex-col gap-3">
      <h1 className="text-lg font-semibold">Create your passkey</h1>
      <p className="text-sm text-muted-foreground">
        A passkey is how you sign in to Wax Works as yourself — on your phone, your computer, or saved in your browser.
        Your device will ask for your fingerprint, face or device PIN twice: once to create it, once to sign in with it.
      </p>
      <button type="button" disabled={busy} className="rounded-md bg-primary px-3 py-2 text-primary-foreground" onClick={() => void create()}>
        Create a passkey
      </button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </main>
  );
}

/** E-01 step 11. */
export function DeadLink() {
  return (
    <main className="mx-auto mt-16 flex w-96 flex-col gap-3">
      <h1 className="text-lg font-semibold">This link has expired or been used</h1>
      <p className="text-sm">Ask the person who added you to send it again.</p>
    </main>
  );
}
