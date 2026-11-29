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
//
// A-166: the browser keeps one session, shared by every tab, and a passkey is
// registered for whichever session is stored when the create prompt runs. So
// the page is bound to the Auth user its link opened — its `sub`, kept at
// verify — and checks it before registering, after registering (deleting a
// passkey that landed on another account), in the confirm action, and after
// the passkey sign-in.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeps } from "@/lib/wax/deps";
import type { LinkType } from "@/lib/auth/port";
import type { EnrolmentResult } from "@/lib/enrolment/confirm";
import { HOME, PERSONAL_SIGN_IN } from "@/lib/routes";
import { Button } from "@/components/ui/button";

type Step = "verifying" | "create" | "unreachable" | "dead";

/** A-166: the page's last word — no button, because nothing on it can put things right. */
type Terminal =
  | { kind: "message"; text: string }
  | { kind: "sign_in"; text: string }; // with a link to the personal sign-in page

const SWAPPED_BEFORE = "This browser is no longer signed in to your invitation — someone signed in here in another tab or window. No passkey was created. Ask the person who added you to send the link again.";
const REMOVED = "Your passkey could not be saved to your account and has been removed. Ask the person who added you to send the link again.";
const ORPHANED = "Your passkey may have been saved to another person's account. Do not use it — tell the person who added you.";
const WRONG_ACCOUNT = "That passkey belongs to a different account. Sign in with the passkey you just created.";
const NOT_SIGNED_IN = "Your passkey is saved, but it did not sign you in. Sign in as yourself with it.";

export function AcceptInvite({ tokenHash, type, confirm }: {
  tokenHash: string | null;
  type: LinkType;
  /**
   * The Server Action: confirms the passkey with Supabase and calls
   * auth_user_link (A-117, A-91). It answers not_enrolment unless the verified
   * session's sub is `expectedSub` (A-166).
   */
  confirm(expectedSub: string): Promise<EnrolmentResult>;
}) {
  const { auth } = useDeps();
  const router = useRouter();
  const [step, setStep] = useState<Step>(tokenHash ? "verifying" : "dead");
  const [error, setError] = useState<string | null>(null);
  const [terminal, setTerminal] = useState<Terminal | null>(null);
  const [busy, setBusy] = useState(false);
  const verified = useRef(false);
  /** A-166 (1): the Auth user the link opened. Every later check compares against it. */
  const enrolmentSub = useRef<string | null>(null);
  /** Set once checks (2) and (3) have passed: the passkey exists and is the person's own. */
  const owned = useRef(false);

  useEffect(() => {
    if (!tokenHash || verified.current) return;
    verified.current = true; // a link's token is single-use: verify it once, even under strict mode
    void (async () => {
      const r = await auth.verifyLink(tokenHash, type);
      if (!r.ok) {
        setStep(r.reason === "unreachable" ? "unreachable" : "dead");
        return;
      }
      // A-166 (1): only an enrolment session with a sub is this link's.
      const c = await auth.claims();
      if (c?.principal !== "enrolment" || !c.sub) {
        setStep("dead");
        return;
      }
      enrolmentSub.current = c.sub;
      setStep("create");
    })();
  }, [auth, tokenHash, type]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch {
      // Once the passkey is the person's own, a throw (from the sign-out or the
      // sign-in) must not send them to create another (observation 50).
      if (owned.current) setTerminal({ kind: "sign_in", text: NOT_SIGNED_IN });
      else setError("Something went wrong creating your passkey. Try again.");
    } finally {
      setBusy(false);
    }
  };

  // A Server Action call that throws is the network: unreachable.
  const confirmOnce = (expectedSub: string): Promise<EnrolmentResult> =>
    confirm(expectedSub).catch(() => ({ ok: false, reason: "unreachable" }));

  // A-117: the write-back after the passkey exists. Only `unreachable` is
  // retried, once; `not_enrolment` and `link_refused` cannot succeed on a retry.
  // A write-back that still fails leaves users.passkey_enrolled_at null and the
  // person signs in normally (A-117's accepted consequence; A-166 (5): checks
  // (2) and (3) have shown the passkey is their own). Only no_passkey — the
  // passkey is not there — sends the person back to create one.
  const record = async (expectedSub: string) => {
    let confirmed = await confirmOnce(expectedSub);
    if (!confirmed.ok && confirmed.reason === "unreachable") confirmed = await confirmOnce(expectedSub);
    if (!confirmed.ok && confirmed.reason === "no_passkey") {
      owned.current = false;
      setError("No passkey was found for you. Create it again.");
      return;
    }
    // E-01 d37: the link's session ends here; the passkey opens the personal session.
    await auth.signOut("local");
    const signIn = await auth.signInWithPasskey();
    if (!signIn.ok) {
      setTerminal({ kind: "sign_in", text: NOT_SIGNED_IN });
      return;
    }
    // A-166 (5): a sign-in that opened someone else's account is ended here, in this browser.
    const after = await auth.claims();
    if (after?.sub !== expectedSub) {
      await auth.signOut("local");
      setTerminal({ kind: "sign_in", text: WRONG_ACCOUNT });
      return;
    }
    router.replace(HOME);
  };

  const create = () => run(async () => {
    const expectedSub = enrolmentSub.current;
    // A-166 (2): register only on the link's own enrolment session.
    const before = await auth.claims();
    if (!expectedSub || before?.principal !== "enrolment" || before.sub !== expectedSub) {
      setTerminal({ kind: "message", text: SWAPPED_BEFORE });
      return;
    }
    const reg = await auth.registerPasskey();
    if (!reg.ok) {
      setError("The passkey was not created. Try again.");
      return;
    }
    // A-166 (3): the session changed while the prompt was open — the passkey is
    // on whoever holds it now. Delete it through that session; confirm nothing.
    const after = await auth.claims();
    if (after?.sub !== expectedSub) {
      const removed = await auth.deletePasskey(reg.passkeyId).catch(() => ({ ok: false }) as const);
      setTerminal({ kind: "message", text: removed.ok ? REMOVED : ORPHANED });
      return;
    }
    owned.current = true;
    await record(expectedSub);
  });

  if (terminal) {
    return (
      <main className="mx-auto mt-16 flex w-96 flex-col gap-3">
        <p role="alert" className="text-sm">
          {terminal.text}
          {terminal.kind === "sign_in" && (
            <>
              {" "}
              <Link href={PERSONAL_SIGN_IN} className="underline">Go to sign in</Link>
            </>
          )}
        </p>
      </main>
    );
  }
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
      <Button type="button" disabled={busy} onClick={() => void create()}>
        Create a passkey
      </Button>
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
