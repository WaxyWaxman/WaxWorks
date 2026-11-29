"use client";
// S-01's administration area (A-90, S-01 d1): the sysadmin principal alone
// sees anything here. Every other principal is told so and sees nothing else —
// no read, no call; no session goes to sign-in. Nothing a Store sells, holds
// or owes is on this surface: the area reaches identity data only.
//
// The shell hands the System Administrator's Auth user id down, because every
// S function's header is p_actor_user_id = auth.uid() (A-113).
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useDeps } from "@/lib/wax/deps";
import type { Claims } from "@/lib/auth/claims";
import { SIGN_IN } from "@/lib/routes";

const Actor = createContext<string | null>(null);

/** The signed-in System Administrator's Auth user id; inside AdminShell only. */
export function useSysadminActor(): string {
  const id = useContext(Actor);
  if (!id) throw new Error("useSysadminActor is used outside AdminShell");
  return id;
}

type State = { status: "loading" } | { status: "ready"; claims: Claims | null };

export function AdminShell({ children }: { children: ReactNode }) {
  const { auth } = useDeps();
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let live = true;
    void auth.claims().then((c) => {
      if (live) setState({ status: "ready", claims: c });
    });
    const off = auth.subscribe((event) => {
      if (event === "signed_out") setState({ status: "ready", claims: null });
    });
    return () => {
      live = false;
      off();
    };
  }, [auth]);

  const claims = state.status === "ready" ? state.claims : null;
  const signedOut = state.status === "ready" && (!claims || !claims.principal);
  useEffect(() => {
    if (signedOut) router.replace(SIGN_IN);
  }, [signedOut, router]);

  if (state.status === "loading") return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (!claims || signedOut) return null;
  if (claims.principal !== "sysadmin" || !claims.sub) {
    return <p className="p-4 text-sm">This area is for WaxWorks System Administrators.</p>;
  }
  return <Actor.Provider value={claims.sub}>{children}</Actor.Provider>;
}
