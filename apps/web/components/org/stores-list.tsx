"use client";
// The minimal Stores list the store account reset sits on at M1 (O-01 d3, d6;
// settled at this order's approval, row 31): each Store's identifiers and store
// account email, Create Store, and the reset — nothing else, and nothing a
// Store sold, holds or owes (O-01 d4). It stands in for O-01 d6's Organization
// screen, which is post-v1 (A-111).
//
// The list is the Store pick's (session_select_store: an Owner any active
// Store, E-01 d27). The identifiers come from `stores`, which is
// store-dimensioned (§5): a session reads the Store in session's row only, so
// another Store's Store ID, position and email are not readable here and the
// row says so rather than inventing them.
//
// The reset (O-01 d3): a typed new password; the Server Action calls
// store_account_reset, then sets the password and signs every session of the
// store account out (A-168 (a)). Until A-168 (b) lands a terminal already
// holding an access token keeps working for up to an hour, so no text says
// "at once" (finding 52).
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type { StoreAccountResetInput } from "@waxworks/contracts";
import type { resetStoreAccount } from "@/lib/auth-acts/actions";
import { useDeps } from "@/lib/wax/deps";
import type { StoreIdentity } from "@/lib/wax/reader";
import { namedStores } from "@/lib/wax/named-stores";
import { useShell } from "@/components/shell/shell-context";
import { useCrossing } from "@/components/pin/manager-line";
import { useManagerHeader } from "@/components/pin/manager-header";
import { answerOrRelock, storeAccountUnconfirmed, UNCONFIRMED } from "@/components/refusals/wording";
import { CREATE_STORE } from "@/lib/routes";
import { Button } from "@/components/ui/button";

export interface StoresActions {
  reset(input: StoreAccountResetInput & { password: string }): ReturnType<typeof resetStoreAccount>;
}

export function StoresList({ actions }: { actions: StoresActions }) {
  const shell = useShell();
  const { wax, reader } = useDeps();
  const [stores, setStores] = useState<StoreIdentity[] | null>(null);
  const [failed, setFailed] = useState(false);
  const holderId = shell.kind === "person" ? shell.holder.user_id : null;

  const read = useCallback(async (): Promise<StoreIdentity[]> => {
    const [readable, named] = await Promise.all([reader.stores(), namedStores(wax, reader, holderId)]);
    return named.map((n) => readable.find((r) => r.store_id === n.store_id)
      ?? { store_id: n.store_id, trading_name: n.trading_name, store_number: null, position: null, store_account_email: null });
  }, [reader, wax, holderId]);

  useEffect(() => {
    let live = true;
    read().then((s) => live && setStores(s), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [read]);

  const reload = useCallback(() => read().then(setStores, () => setFailed(true)), [read]);

  return (
    <main className="mx-auto mt-8 flex w-full max-w-2xl flex-col gap-4 p-4">
      <div className="flex items-baseline gap-3">
        <h1 className="text-lg font-semibold">Stores</h1>
        <Link className="text-sm underline" href={CREATE_STORE}>Create Store</Link>
      </div>
      {failed && <p role="alert" className="text-sm text-destructive">The Stores could not be read. Try again.</p>}
      {stores === null && !failed && <p className="text-sm text-muted-foreground">Loading…</p>}
      {stores?.map((s) => <StoreRow key={s.store_id} store={s} actions={actions} reload={reload} />)}
    </main>
  );
}

function StoreRow({ store, actions, reload }: { store: StoreIdentity; actions: StoresActions; reload(): Promise<void> }) {
  const shell = useShell();
  const crossing = useCrossing();
  const header = useManagerHeader("Reset store account");
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "alert" | "status"; text: string } | null>(null);
  const readable = store.store_number !== null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setMessage(null);
    const typed = password;
    setPassword(""); // O-01 d3: typed, never shown again, never kept
    try {
      const h = await header();
      if (!h) return;
      let r: Awaited<ReturnType<StoresActions["reset"]>>;
      try {
        r = await actions.reset({ ...h, p_store_id: store.store_id, password: typed });
      } catch {
        // A-91 not all-or-nothing: whether the password changed is unknown.
        setMessage({ kind: "alert", text: UNCONFIRMED });
        void reload();
        return;
      }
      if (!r.ok) {
        const text = answerOrRelock(crossing, "resetStore", r.refusal, undefined, shell.kind);
        if (text !== null) setMessage({ kind: "alert", text });
        return;
      }
      setOpen(false);
      setMessage(
        r.account === "reset" ? { kind: "status", text: "Password changed. Terminals can no longer sign in; any still open stop within the hour." }
          : r.account === "not_signed_out" ? { kind: "alert", text: `The store account password is changed, but the terminals of ${store.trading_name} were not signed out. Reset again.` }
          : r.account === "created" ? { kind: "status", text: "The store account was created." }
          : r.account === "unusable" ? { kind: "alert", text: "That store account email cannot be used. Ask WaxWorks to correct it." }
          : r.account === "unconfirmed" ? { kind: "alert", text: storeAccountUnconfirmed(store.trading_name) }
          : { kind: "alert", text: "The store account could not be changed. Try again." },
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={store.trading_name} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <span className="font-medium">{store.trading_name}</span>
      {readable ? (
        <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">Store ID</dt>
          <dd>{store.store_number}</dd>
          <dt className="text-muted-foreground">Position</dt>
          <dd>{store.position}</dd>
          <dt className="text-muted-foreground">Store account</dt>
          <dd>{store.store_account_email}</dd>
        </dl>
      ) : (
        <p className="text-muted-foreground">Its Store ID, position and store account email are read from that Store: pick it to see them.</p>
      )}
      {!open && <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setOpen(true)}>Reset store account</Button>}
      {open && (
        <form className="flex flex-col gap-2" onSubmit={(e) => void submit(e)}>
          <p>Terminals of {store.trading_name} can no longer sign in after a reset; any still open stop within the hour.</p>
          <label className="flex flex-col gap-1">
            <span>New store account password</span>
            <input className="rounded-md border px-3 py-2" type="password" value={password} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={!password || busy}>Reset</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setPassword(""); setOpen(false); }}>Cancel</Button>
          </div>
        </form>
      )}
      {message && <p role={message.kind} className={message.kind === "alert" ? "text-destructive" : ""}>{message.text}</p>}
    </section>
  );
}
