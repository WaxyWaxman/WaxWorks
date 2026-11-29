"use client";
// The Store pick on a personal session (E-01 d27, d36, d40; O-01 d8, d9).
// The list is session_select_store's — an Owner any active Store, a Manager
// their own (E-01 d27; O-01 d9) — and the pick is a write the access-token hook
// copies into the next token (A-87), so a pick is the call and then a refresh:
// one act, never a sign-out.
import { useState } from "react";
import { session_select_store } from "@waxworks/contracts";
import { refusalOf } from "@/lib/wax/refusal";
import { useDeps } from "@/lib/wax/deps";
import { personalHeader } from "@/lib/session/personal-header";
import { Button } from "@/components/ui/button";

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
      await session_select_store(wax, { ...personalHeader(holderId), p_store_id: store_id });
      const r = await auth.refresh();
      if (!r.ok) {
        setError("The Store was picked, but the session could not be renewed. Sign in again.");
        return;
      }
      onPicked(store_id);
    } catch (e) {
      const key = refusalOf(e)?.key ?? null;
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
          <Button key={s.store_id} variant={s.store_id === current ? "default" : "outline"} className="justify-start" type="button" disabled={busy} aria-current={s.store_id === current ? "true" : undefined}
            onClick={() => void pick(s.store_id)}>
            {s.trading_name}
          </Button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </section>
  );
}
