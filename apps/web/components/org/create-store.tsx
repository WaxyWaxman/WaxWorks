"use client";
// O-01 d2's Create Store (A-111), behind the manager-only line and O-01 d1's
// Owner question. Trading name, store account email and the store account
// password the Owner types (O-01 d3). The Server Action calls store_create
// with the email alone — the password goes to the Auth call and nowhere else
// (conventions §5, A-91, A-93) — then creates and links the store account.
//
// The Store ID and position are minted by the function and shown read-only
// (O-01 d2, A-142, M-06 d70). On a personal session the new Store becomes the
// Owner's pick (E-01 d36, d43): the session is renewed so the access-token
// hook copies it into the claims (A-87), and the app lands there. On a store
// session the store session's own Store is untouched.
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { StoreCreateInput } from "@waxworks/contracts";
import type { createStore, CreatedStore, StoreAccount } from "@/lib/auth-acts/actions";
import { useDeps } from "@/lib/wax/deps";
import { useShell } from "@/components/shell/shell-context";
import { useManagerHeader } from "@/components/pin/manager-header";
import { useCrossing } from "@/components/pin/manager-line";
import { answerOrRelock, storeAccountUnconfirmed, UNCONFIRMED } from "@/components/refusals/wording";
import { HOME, STORES } from "@/lib/routes";
import { Button } from "@/components/ui/button";

export type CreateStoreAction = (input: StoreCreateInput & { password: string }) => ReturnType<typeof createStore>;

type Done = { store: CreatedStore; account: StoreAccount; renewed: boolean | null };

export function CreateStore({ action }: { action: CreateStoreAction }) {
  const shell = useShell();
  const crossing = useCrossing();
  const { auth } = useDeps();
  const router = useRouter();
  const header = useManagerHeader("Create Store");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; onEmail: boolean; unconfirmed: boolean } | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const valid = name.trim() !== "" && email.trim() !== "" && password !== "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const typed = password;
    setPassword(""); // O-01 d3: never shown again, never kept
    try {
      const h = await header();
      if (!h) return;
      let r: Awaited<ReturnType<CreateStoreAction>>;
      try {
        r = await action({ ...h, p_trading_name: name, p_store_account_email: email.trim(), password: typed });
      } catch {
        // A-91 not all-or-nothing, A-142: it may have committed — a retry could mint a second Store.
        setError({ text: UNCONFIRMED, onEmail: false, unconfirmed: true });
        return;
      }
      if (!r.ok) {
        const text = answerOrRelock(crossing, "createStore", r.refusal, undefined, shell.kind);
        if (text === null) return;
        setError({ text, onEmail: r.refusal.key === "invalid_input" && r.refusal.detail === "p_store_account_email", unconfirmed: false });
        return;
      }
      // E-01 d43: on a personal session the pick moved in the same act; a new token carries it.
      const renewed = shell.kind === "person" ? (await auth.refresh()).ok : null;
      setDone({ store: r.store, account: r.account, renewed });
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const { store, account, renewed } = done;
    return (
      <main className="mx-auto mt-16 flex w-96 flex-col gap-3">
        <section aria-label={`${store.trading_name} created`} className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
          <h1 className="text-lg font-semibold">{store.trading_name}</h1>
          <dl className="grid grid-cols-2 gap-1">
            <dt className="text-muted-foreground">Store ID</dt>
            <dd>{store.store_number}</dd>
            <dt className="text-muted-foreground">Position</dt>
            <dd>{store.position}</dd>
          </dl>
          <p className="text-muted-foreground">The Store ID and position are assigned by the system and cannot be changed.</p>
          {account === "created" && <p role="status">Its store account is ready: sign a terminal in with that email and password.</p>}
          {account === "unusable" && (
            <p role="status">{store.trading_name} exists, but that email cannot be its store account. Ask WaxWorks to correct the store account email; then reset the store account to create it.</p>
          )}
          {account === "failed" && <p role="status">{store.trading_name} has no store account yet. The store account reset on the Stores list creates it.</p>}
          {account === "unconfirmed" && <p role="alert">{storeAccountUnconfirmed(store.trading_name)}</p>}
          {renewed === false && <p role="alert" className="text-destructive">The session could not be renewed. Sign in again to work at {store.trading_name}.</p>}
          <p>Nobody is assigned to it yet; assign people to it under Users.</p>
        </section>
        {renewed && <Button type="button" className="self-start" onClick={() => router.replace(HOME)}>Go to {store.trading_name}</Button>}
      </main>
    );
  }

  return (
    <main className="mx-auto mt-16 w-96">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        <h1 className="text-lg font-semibold">Create Store</h1>
        <p className="text-sm text-muted-foreground">The system assigns the Store ID and position. The store account is what its terminals sign in with.</p>
        <label className="flex flex-col gap-1 text-sm">
          <span>Trading name</span>
          <input className="rounded-md border px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>Store account email</span>
          <input className="rounded-md border px-3 py-2" type="email" value={email} aria-invalid={error?.onEmail ? "true" : undefined}
            onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>Store account password</span>
          <input className="rounded-md border px-3 py-2" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error.text}</p>}
        {error?.unconfirmed && <Link className="text-sm underline" href={STORES}>Stores</Link>}
        <Button type="submit" disabled={!valid || busy}>Create Store</Button>
      </form>
    </main>
  );
}
