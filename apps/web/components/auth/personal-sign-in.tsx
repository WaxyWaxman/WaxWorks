"use client";
// Personal sign-in (E-01 step 7, d33): a Manager or Owner signs in as
// themselves with a passkey and no password, and nothing else — no SMS, no
// emailed code, no fallback. No *forgot* link (M-04 d38): a lost passkey is
// re-enrolled through an Owner. Employees have no personal session (d27); the
// access-token hook issues them no token (A-122), and the page says so.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeps } from "@/lib/wax/deps";
import { HOME, SIGN_IN } from "@/lib/routes";

export function PersonalSignIn() {
  const { auth } = useDeps();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    const r = await auth.signInWithPasskey();
    setBusy(false);
    if (r.ok) {
      router.replace(HOME);
      return;
    }
    setError(
      r.reason === "no_principal" ? "This account has no personal session. Work from the counter with your initials."
        : r.reason === "unreachable" ? "Sign-in could not reach the server. Try again."
        : "That passkey did not sign you in.",
    );
  };

  return (
    <main className="mx-auto mt-16 flex w-96 flex-col gap-3">
      <h1 className="text-lg font-semibold">Sign in as yourself</h1>
      <p className="text-sm text-muted-foreground">
        Nothing asks for your initials or a PIN and nothing lapses; you pick a Store and may switch.
      </p>
      <button type="button" disabled={busy} className="rounded-md bg-primary px-3 py-2 text-primary-foreground" onClick={() => void signIn()}>
        Sign in with a passkey
      </button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <p className="mt-6 text-sm"><Link className="underline" href={SIGN_IN}>Open a store session instead</Link></p>
    </main>
  );
}
