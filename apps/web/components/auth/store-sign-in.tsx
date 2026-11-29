"use client";
// Store account sign-in (E-01 step 0, d24): the Store's own email and password
// open a store session on this terminal. A password sign-in and nothing else —
// the hook issues a store session from no other method (A-130) — and no second
// step (d34). No *forgot* link (M-04 d38): an Owner resets the store account.
// A wrong password, an unknown email and a closed Store read the same (the
// prototype's one wording; O-01 d7).
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeps } from "@/lib/wax/deps";
import { HOME, PERSONAL_SIGN_IN } from "@/lib/routes";

export function StoreSignIn() {
  const { auth } = useDeps();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await auth.signInWithPassword(email.trim(), password);
    setBusy(false);
    if (r.ok) {
      router.replace(HOME);
      return;
    }
    setPassword("");
    setError(r.reason === "unreachable" ? "Sign-in could not reach the server. Try again." : "That email and password were not accepted.");
  };

  return (
    <main className="mx-auto mt-16 w-96">
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <h1 className="text-lg font-semibold">Open a store session on this terminal</h1>
        <p className="text-sm text-muted-foreground">
          Shared and always on. Staff enter their initials on top of it; Managers their PIN at the manager-only line.
          It ends when somebody signs out or an Owner resets the store account.
        </p>
        <label className="flex flex-col gap-1 text-sm">
          <span>Store account email</span>
          <input className="rounded-md border px-3 py-2" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>Password</span>
          <input className="rounded-md border px-3 py-2" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="submit" disabled={busy} className="rounded-md bg-primary px-3 py-2 text-primary-foreground">Sign in the store</button>
      </form>
      <p className="mt-6 text-sm">
        A Manager or Owner? <Link className="underline" href={PERSONAL_SIGN_IN}>Sign in as yourself</Link>
      </p>
    </main>
  );
}
