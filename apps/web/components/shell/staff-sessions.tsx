"use client";
// The staff session belongs to the terminal, not to a screen (E-01 step 3 with
// M-06 d45: it stays active on that terminal for the period of inactivity). Each
// route group mounts its own AppShell, so moving from a (till) screen to a
// (back) screen unmounts one shell and mounts the next; the session is held
// here, in the root layout's providers, which persist across both.
//
// One store session at a time: a different Store's shell gets a fresh staff
// session, and the old one ends. Signing out ends it (E-01 d24).
import { createContext, useContext, useState, type ReactNode } from "react";
import { StaffSession } from "@/lib/session/staff-session";

export interface StaffSessions {
  /** The staff session for this Store's store session, made on first use. */
  forStore(storeId: string): StaffSession;
  /** Ends the held staff session: the store session is over. */
  end(): void;
}

export function createStaffSessions(): StaffSessions {
  let held: { storeId: string; session: StaffSession } | null = null;
  return {
    forStore(storeId) {
      if (held?.storeId !== storeId) {
        held?.session.end("signed_out");
        held = { storeId, session: new StaffSession() };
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
