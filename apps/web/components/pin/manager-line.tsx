"use client";
// The manager-only line around a manager-locked area (E-01 d26, d32; M-04 d24).
// Mounted in the area's layout, so it persists while the person moves between
// the area's pages and is asked once per crossing, not per page or per action.
//
// On a store session it always asks for a PIN (E-01 Requirements; d26); on a
// personal session it never does (d27) — the session already proved who it is.
// What crossing authorizes is checked again by every manager-only write (A-89);
// this only decides what renders.
//
// The crossing (useCrossing): who crossed — the PIN's holder on a store
// session, the session holder on a personal one (M-04 d31) — and, on a store
// session, the PIN itself, which every M / O write sends again because each
// resolves it inside the function (A-89). It is held in memory for as long as
// the area is open and no longer: M-04 d24's accepted consequence. `relock`
// ends the crossing when a write says the crosser no longer qualifies (A-140),
// so the line asks again.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Actor } from "@/lib/session/actor";
import { useShell } from "@/components/shell/shell-context";
import { PinPad } from "./pin-pad";

/** Who crossed: the Manager or Owner whose PIN opened the area, or null on a personal session (the holder is the authority). */
const ManagerAuthorization = createContext<Actor | null>(null);

export function useManagerAuthorization(): Actor | null {
  return useContext(ManagerAuthorization);
}

export interface Crossing {
  /** The person who crossed (M-04 d31): the PIN's holder, or the personal session's holder. */
  by: Actor;
  /** The crossing PIN on a store session; null on a personal session. */
  pin: string | null;
  /** Ends the crossing with a notice shown above the pad; false on a personal session, where there is no line to cross again. */
  relock(notice: string): boolean;
}

const CrossingContext = createContext<Crossing | null>(null);

export function useCrossing(): Crossing {
  const c = useContext(CrossingContext);
  if (!c) throw new Error("useCrossing: rendered outside a ManagerLine");
  return c;
}

export function ManagerLine({ area, children }: { area: string; children: ReactNode }) {
  const shell = useShell();
  const [crossed, setCrossed] = useState<{ by: Actor; pin: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const relock = useCallback((text: string) => {
    if (shell.kind === "person") return false;
    setCrossed(null);
    setNotice(text);
    return true;
  }, [shell.kind]);

  const holder = shell.kind === "person" ? shell.holder : null;
  const crossing = useMemo<Crossing | null>(() => {
    if (holder) return { by: holder, pin: null, relock };
    return crossed ? { by: crossed.by, pin: crossed.pin, relock } : null;
  }, [holder, crossed, relock]);

  if (shell.kind === "person") return <CrossingContext.Provider value={crossing}>{children}</CrossingContext.Provider>;
  if (!crossed || !crossing) {
    return (
      <>
        {notice && <p role="status" className="mx-auto mb-2 w-72 text-sm text-destructive">{notice}</p>}
        <PinPad area={area} terminalId={shell.terminalId} staff={shell.staff} onAuthorized={(by, pin) => { setNotice(null); setCrossed({ by, pin }); }} />
      </>
    );
  }
  return (
    <ManagerAuthorization.Provider value={crossed.by}>
      <CrossingContext.Provider value={crossing}>{children}</CrossingContext.Provider>
    </ManagerAuthorization.Provider>
  );
}
