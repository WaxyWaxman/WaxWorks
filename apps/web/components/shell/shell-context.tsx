"use client";
// What a screen inside the shell may ask of it: who is acting, and — on a store
// session — the terminal and the staff session. A screen never decides which
// kind of session it is on; the shell does, from the claims (A-87).
import { createContext, useContext } from "react";
import type { Actor } from "@/lib/session/actor";

export interface IdentifyRequest {
  /** What is being attributed — shown on the prompt. */
  reason: string;
  /**
   * E-01 d12, d15: opening a new Sale, a pay-out, an adjustment, a void ask
   * every time on a store session, session or not. The acts are other orders';
   * this is the switch they set.
   */
  everyTime?: boolean;
  /**
   * E-01 step 2: open a staff session with the answer. Without it the prompt
   * runs inline (E-01 d5): it returns the actor for this one act and opens nothing.
   */
  opensSession?: boolean;
}

export type ShellValue =
  | {
      kind: "store";
      /** The Store in session (the store account's Store). */
      storeId: string;
      terminalId: string;
      terminalName: string;
      /** The open staff session's actor, or null. */
      staff: Actor | null;
      /** The actor for an attributable act, prompting where needed; null when cancelled (E-01 d19). */
      identify(req: IdentifyRequest): Promise<Actor | null>;
      /** E-01 d10: an Open Sale on this terminal suppresses the lapse — E-05 U wires it at M4. */
      setLapseSuppressed(on: boolean): void;
    }
  | {
      kind: "person";
      /** The session holder: every act is theirs (E-01 d27). */
      holder: Actor;
      storeId: string | null;
      identify(req: IdentifyRequest): Promise<Actor | null>;
    };

export const ShellContext = createContext<ShellValue | null>(null);

export function useShell(): ShellValue {
  const v = useContext(ShellContext);
  if (!v) throw new Error("useShell: rendered outside the shell");
  return v;
}
