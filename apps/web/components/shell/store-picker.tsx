"use client";
// The Store pick on a personal session (E-01 d27, d36, d40; O-01 d8, d9).
// The list is session_select_store's — an Owner any active Store, a Manager
// their own (E-01 d27; O-01 d9) — and the pick is a write the access-token hook
// copies into the next token (A-87), so a pick is the call and then a refresh:
// one act, never a sign-out.
import { useState } from "react";
import { ContractError, session_select_store } from "@waxworks/contracts";
import { useDeps } from "@/lib/wax/deps";

export interface PickableStore {
  store_id: string;
  trading_name: string;
}

export function StorePicker({ holderId, stores, current, onPicked }: {
  holderId: string;
  stores: PickableStore[];
  current: string | null;
  onPicked(store_id: string): void;
}) {
  const { wax, auth } = useDeps();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (store_id: string) => {
    setBusy(true);
    setError(null);
    try {
      await session_select_store(wax, { p_actor_user_id: holderId, p_actor_initials: null, p_terminal_id: null, p_store_id: store_id });
      const r = await auth.refresh();
      if (!r.ok) {
        setError("The Store was picked, but the session could not be renewed. Sign in again.");
        return;
      }
      onPicked(store_id);
    } catch (e) {
      const key = e instanceof ContractError ? e.key : null;
      // O-01 d8: a closed Store is refused not_found; E-01 d27, O-01 d9: one not theirs, role_refused.
      setError(key === "not_found" || key === "role_refused"
        ? "That Store cannot be picked: it is closed, or not one of yours."
        : "The Store could not be picked. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto mt-16 w-96">
      <h1 className="text-lg font-semibold">Which Store?</h1>
      <p className="text-sm text-muted-foreground">Everything Store-scoped — a Sale, a receiving, a setting — applies to the Store you pick. Switching is one act.</p>
      {stores.length === 0 && <p className="mt-3 text-sm">You are not assigned to any active Store. An Owner assigns people to Stores.</p>}
      <div className="mt-3 flex flex-col gap-2">
        {stores.map((s) => (
          <button key={s.store_id} type="button" disabled={busy} aria-current={s.store_id === current ? "true" : undefined}
            className={"rounded-md border px-3 py-2 text-left " + (s.store_id === current ? "bg-primary text-primary-foreground" : "")}
            onClick={() => void pick(s.store_id)}>
            {s.trading_name}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </section>
  );
}
