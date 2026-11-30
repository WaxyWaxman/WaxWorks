"use client";
// The header an M / O write sends from inside a manager-locked area (§6, A-89):
// on a personal session the holder is the actor and nothing else rides along
// (E-01 d27); on a store session the actor is the staff session's person —
// asked for inline when none is open (E-01 d5) — the terminal is named (A-94)
// and the crossing PIN is sent again, because every M / O function resolves it
// itself (A-89). Null when the inline prompt is cancelled (E-01 d19).
import { useCallback } from "react";
import { useShell } from "@/components/shell/shell-context";
import { personalHeader } from "@/lib/session/personal-header";
import { useCrossing } from "./manager-line";

export interface ManagerHeader {
  p_actor_user_id: string;
  p_actor_initials: string | null;
  p_terminal_id: string | null;
  p_manager_pin: string | null;
}

export function useManagerHeader(reason: string): () => Promise<ManagerHeader | null> {
  const shell = useShell();
  const crossing = useCrossing();
  return useCallback(async () => {
    if (shell.kind === "person") return { ...personalHeader(shell.holder.user_id), p_manager_pin: null };
    const actor = await shell.identify({ reason });
    if (!actor) return null;
    return { p_actor_user_id: actor.user_id, p_actor_initials: actor.initials, p_terminal_id: shell.terminalId, p_manager_pin: crossing.pin };
  }, [shell, crossing.pin, reason]);
}
