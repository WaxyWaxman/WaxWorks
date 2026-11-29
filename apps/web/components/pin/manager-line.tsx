"use client";
// The manager-only line around a manager-locked area (E-01 d26, d32; M-04 d24).
// Mounted in the area's layout, so it persists while the person moves between
// the area's pages and is asked once per crossing, not per page or per action.
//
// On a store session it always asks for a PIN (E-01 Requirements; d26); on a
// personal session it never does (d27) — the session already proved who it is.
// What crossing authorizes is checked again by every manager-only write (A-89);
// this only decides what renders.
import { createContext, useContext, useState, type ReactNode } from "react";
import type { Actor } from "@/lib/session/actor";
import { useShell } from "@/components/shell/shell-context";
import { PinPad } from "./pin-pad";

/** Who crossed: the Manager or Owner whose PIN opened the area, or null on a personal session (the holder is the authority). */
const ManagerAuthorization = createContext<Actor | null>(null);

export function useManagerAuthorization(): Actor | null {
  return useContext(ManagerAuthorization);
}

export function ManagerLine({ area, children }: { area: string; children: ReactNode }) {
  const shell = useShell();
  const [by, setBy] = useState<Actor | null>(null);

  if (shell.kind === "person") return <>{children}</>;
  if (!by) return <PinPad area={area} terminalId={shell.terminalId} staff={shell.staff} onAuthorized={setBy} />;
  return <ManagerAuthorization.Provider value={by}>{children}</ManagerAuthorization.Provider>;
}
