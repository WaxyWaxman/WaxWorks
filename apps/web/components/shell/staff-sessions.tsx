"use client";
// The staff session belongs to the terminal, not to a screen (E-01 step 3 with
// M-06 d45: it stays active on that terminal for the period of inactivity). Each
// route group mounts its own AppShell, so moving from a (till) screen to a
// (back) screen unmounts one shell and mounts the next; the session is held
// here, in the root layout's providers, which persist across both.
//
// One store session at a time, keyed by its own identity — the Store and the
// Auth session id, which is new at every sign-in — so a later store session at
// the same Store never inherits the previous one's staff session (E-01 d5).
// Signing out ends it (E-01 d24), and so does any claim that is not a store
// session (app-shell.tsx).
import { createContext, useContext, useState, type ReactNode } from "react";
import type { Claims } from "@/lib/auth/claims";
import { StaffSession } from "@/lib/session/staff-session";

/** The identity of a store session: its Store and its Auth session. */
export function storeSessionKey(claims: Claims): string {
  return `${claims.store_id ?? ""}|${claims.session_id ?? ""}`;
}

export interface StaffSessions {
  /** The staff session for this store session (storeSessionKey), made on first use. */
  forStore(key: string): StaffSession;
  /** Ends the held staff session: the store session is over. */
  end(): void;
}

export function createStaffSessions(): StaffSessions {
  let held: { key: string; session: StaffSession } | null = null;
  return {
    forStore(key) {
      if (held?.key !== key) {
        held?.session.end("signed_out");
        held = { key, session: new StaffSession() };
      }
      return held.session;
    },
    end() {
      held?.session.end("signed_out");
      held = null;
    },
  };
}

const StaffSessionsContext = createContext<StaffSessions | null>(null);

export function StaffSessionsProvider({ children }: { children: ReactNode }) {
  const [sessions] = useState(createStaffSessions);
  return <StaffSessionsContext.Provider value={sessions}>{children}</StaffSessionsContext.Provider>;
}

export function useStaffSessions(): StaffSessions {
  const sessions = useContext(StaffSessionsContext);
  if (!sessions) throw new Error("useStaffSessions outside StaffSessionsProvider (app/providers.tsx mounts it)");
  return sessions;
}
