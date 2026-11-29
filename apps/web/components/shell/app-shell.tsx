"use client";
// The app shell: who signed in decides what is on screen (A-87; the prototype's
// E-01 map row). A store session gets the store shell — terminal, staff session,
// prompt and pad; a personal session the personal shell — the Store pick and
// nothing that asks; an enrolment session nothing but a pointer back to its
// passkey step (A-117, E-01 d37); no session, the sign-in page.
//
// When Auth drops the session — a refused refresh, which is how a demoted or
// deactivated person's personal session ends (M-04 d45, A-122) — the shell goes
// to sign-in rather than drawing screens that every read would refuse.
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useDeps } from "@/lib/wax/deps";
import type { Claims } from "@/lib/auth/claims";
import { ADMIN, SIGN_IN } from "@/lib/routes";
import { StoreShell } from "./store-shell";
import { PersonalShell } from "./personal-shell";
import { storeSessionKey, useStaffSessions } from "./staff-sessions";

type State = { status: "loading" } | { status: "ready"; claims: Claims | null };

export function AppShell({ storeScoped, children }: { storeScoped: boolean; children: ReactNode }) {
  const { auth } = useDeps();
  const sessions = useStaffSessions();
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let live = true;
    const load = async () => {
      const c = await auth.claims();
      if (live) setState({ status: "ready", claims: c });
    };
    void load();
    const off = auth.subscribe((event) => {
      if (event === "signed_out") setState({ status: "ready", claims: null });
      else void load();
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

  // E-01 d5, d24: a staff session lives on one store session only. Claims that
  // are anything else — none (a dropped or signed-out session), a personal
  // session, an enrolment — end the held one, so a later store session at the
  // same Store never inherits it.
  // S-01 d1, d4: a System Administrator's session lands in the administration
  // area, not the Store pick; nothing of any Store is drawn for it.
  const sysadmin = state.status === "ready" && claims?.principal === "sysadmin";
  useEffect(() => {
    if (sysadmin) router.replace(ADMIN);
  }, [sysadmin, router]);

  const notStore = state.status === "ready" && claims?.principal !== "store";
  useEffect(() => {
    if (notStore) sessions.end();
  }, [notStore, sessions]);

  if (state.status === "loading") return <p className="p-4 text-sm text-muted-foreground">Loading…</p>;
  if (!claims || signedOut) return null;

  switch (claims.principal) {
    case "store":
      return <StoreShell key={storeSessionKey(claims)} claims={claims}>{children}</StoreShell>;
    case "person":
      return <PersonalShell key={claims.user_id ?? ""} claims={claims} storeScoped={storeScoped}>{children}</PersonalShell>;
    case "enrolment":
      return <p className="p-4 text-sm">Finish creating your passkey from the link in your email. Nothing else opens until you do.</p>;
    default:
      // A System Administrator reaches the administration area and nothing of any Store (S-01 d1).
      return <p className="p-4 text-sm">This session reaches no Store. Opening the administration area…</p>;
  }
}
