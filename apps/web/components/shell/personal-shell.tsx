"use client";
// The shell on a personal session (E-01 step 7, d27, d36, d40, d41; O-01 d8).
//
// - Nothing asks for initials or a PIN and nothing lapses (d27): the holder is
//   the actor of every act, the manager-only line opens by itself, and no
//   staff session or timer is built here.
// - A Store is picked and may be switched; the pick is shown (d27). A session
//   whose claims carry no Store opens on the picker (d40).
// - An Owner whose Organization has no Store lands on Create Store, and no
//   Store-scoped route renders (d36).
// - An Owner with cleared initials or PIN meets the forced step first (d41).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { session_select_store } from "@waxworks/contracts";
import { useDeps } from "@/lib/wax/deps";
import { personalHeader } from "@/lib/session/personal-header";
import type { Claims } from "@/lib/auth/claims";
import type { Actor } from "@/lib/session/actor";
import type { Me, PinHeld } from "@/lib/wax/reader";
import { CREATE_STORE, SIGN_IN } from "@/lib/routes";
import { ShellContext, type ShellValue } from "./shell-context";
import { StorePicker, type PickableStore } from "./store-picker";
import { OwnerSetup } from "./owner-setup";
import { Button } from "@/components/ui/button";

interface Loaded {
  me: Me;
  pinHeld: PinHeld;
  stores: PickableStore[];
}

type State = { status: "loading" } | { status: "failed" } | ({ status: "ready" } & Loaded);

export function PersonalShell({ claims, storeScoped, children }: { claims: Claims; storeScoped: boolean; children: ReactNode }) {
  const { wax, auth, reader } = useDeps();
  const router = useRouter();
  const userId = claims.user_id ?? "";
  const [state, setState] = useState<State>({ status: "loading" });
  const [setupDone, setSetupDone] = useState(false);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [me, pinHeld, pick] = await Promise.all([
          reader.me(userId),
          reader.pinHeld(userId),
          // p_store_id null changes nothing and reports what may be picked (§6).
          session_select_store(wax, { ...personalHeader(userId), p_store_id: null }),
        ]);
        if (!live) return;
        setState(me ? { status: "ready", me, pinHeld, stores: pick.stores } : { status: "failed" });
      } catch {
        if (live) setState({ status: "failed" });
      }
    })();
    return () => {
      live = false;
    };
  }, [wax, reader, userId]);

  const ready = state.status === "ready" ? state : null;
  const store = ready?.stores.find((s) => s.store_id === claims.store_id) ?? null;
  const noStoreOwner = !!ready && ready.stores.length === 0 && ready.me.role === "owner";
  const needsInitials = !!ready && ready.me.role === "owner" && ready.me.store_count > 0 && ready.me.initials === null;
  const needsPin = !!ready && ready.me.role === "owner" && ready.me.store_count > 0 && ready.pinHeld === false;
  const gated = (needsInitials || needsPin) && !setupDone;

  // E-01 d36: nothing Store-scoped is reachable; the landing is Create Store.
  const toCreateStore = !gated && noStoreOwner && storeScoped;
  useEffect(() => {
    if (toCreateStore) router.replace(CREATE_STORE);
  }, [toCreateStore, router]);

  const holder: Actor | null = useMemo(
    () => (ready ? { user_id: ready.me.user_id, display_name: ready.me.display_name, role: ready.me.role, initials: null } : null),
    [ready],
  );
  const identify = useCallback(async () => holder, [holder]);
  const value: ShellValue | null = useMemo(
    () => (holder ? { kind: "person", holder, storeId: store?.store_id ?? null, identify } : null),
    [holder, store, identify],
  );

  // E-01 d27: a personal session never lapses, so every state below offers this.
  const signOut = async () => {
    await auth.signOut();
    router.replace(SIGN_IN);
  };

  if (state.status === "loading") return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (state.status === "failed" || !ready || !value) {
    return (
      <div className="flex items-center gap-3 p-4 text-sm">
        <p>This session could not be loaded. Sign in again.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void signOut()}>Sign out</Button>
      </div>
    );
  }
  if (gated) return <OwnerSetup userId={userId} needsInitials={needsInitials} needsPin={needsPin} onDone={() => setSetupDone(true)} onSignOut={() => void signOut()} />;
  if (toCreateStore) return null;

  const pickerNeeded = storeScoped && !store;
  return (
    <ShellContext.Provider value={value}>
      <header className="flex items-center gap-3 border-b px-4 py-2 text-sm">
        <span className="font-semibold">Wax Works</span>
        {store && <span aria-label="Store in session">{store.trading_name} · as yourself</span>}
        {store && ready.stores.length > 1 && (
          <Button type="button" variant="link" onClick={() => setSwitching((s) => !s)}>Switch Store</Button>
        )}
        <span className="text-muted-foreground">{ready.me.display_name}</span>
        <Button type="button" variant="link" className="ml-auto" onClick={() => void signOut()}>Sign out</Button>
      </header>
      {pickerNeeded || switching ? (
        <StorePicker holderId={userId} stores={ready.stores} current={store?.store_id ?? null} onPicked={() => setSwitching(false)} />
      ) : (
        <main className="flex-1">{children}</main>
      )}
    </ShellContext.Provider>
  );
}
