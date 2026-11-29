"use client";
// The identification prompt (E-01 step 2, d19, d22, d25). A till component, so a
// client one (A-2).
//
// - Resolves as you type, on a full match: no Enter, no OK button (d19).
// - Exact, not prefix; one character is enough (d22). The match is the
//   database's: every keystroke asks actor_resolve, which looks among the
//   active people assigned to this Store (d25) — the prompt holds no staff list
//   and shows no picker (d19's *deliberately not a picker*).
// - Anything short of a match reads *keep typing*, never an error: the prompt
//   cannot tell a partial from a miss without a staff list, and a person
//   mid-keystroke has done nothing wrong (d19).
// - Confirms with the person's name, never the letters (d19, M-04 d16).
// - Escape cancels the action, not just the dialog (d19): the caller is told.
//
// The resolved name is painted for CONFIRM_MS before the prompt commits, and a
// further keystroke in that time withdraws it — which is how `RDX` is reachable
// though `RD` resolves on the way (d19). The interval is the prototype's
// (prototype/src/components/Identify.tsx). See the order's open question on d19.
import { useEffect, useRef, useState } from "react";
import { actor_resolve, ContractError, type WaxClient } from "@waxworks/contracts";
import { useDeps } from "@/lib/wax/deps";
import type { Actor } from "@/lib/session/actor";
import { Button } from "@/components/ui/button";

export const CONFIRM_MS = 140;

type Hint = { kind: "empty" } | { kind: "partial" } | { kind: "resolved"; actor: Actor } | { kind: "fault" };

export interface IdentificationPromptProps {
  terminalId: string;
  /** What is being attributed — "Open a new Sale". */
  reason: string;
  onResolved(actor: Actor): void;
  /** Escape: the action is cancelled (E-01 d19). */
  onCancel(): void;
}

async function resolve(wax: WaxClient, typed: string, terminalId: string): Promise<Hint> {
  try {
    const r = await actor_resolve(wax, { p_initials: typed, p_terminal_id: terminalId });
    return { kind: "resolved", actor: { user_id: r.user_id, display_name: r.display_name, role: r.role, initials: typed.trim().toUpperCase() } };
  } catch (e) {
    if (e instanceof ContractError && e.key === "not_found") return { kind: "partial" };
    return { kind: "fault" };
  }
}

export function IdentificationPrompt({ terminalId, reason, onResolved, onCancel }: IdentificationPromptProps) {
  const { wax } = useDeps();
  const [typed, setTyped] = useState("");
  const [hint, setHint] = useState<Hint>({ kind: "empty" });
  const latest = useRef("");
  const input = useRef<HTMLInputElement>(null);
  const resolvedRef = useRef(onResolved);
  const cancelRef = useRef(onCancel);
  useEffect(() => {
    resolvedRef.current = onResolved;
    cancelRef.current = onCancel;
  });

  useEffect(() => input.current?.focus(), []);

  // E-01 d19: Escape cancels the action. Subscribed once, so a re-render mid-keystroke cannot miss it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Commit after the name has been on screen; a further keystroke cancels it.
  const resolvedActor = hint.kind === "resolved" ? hint.actor : null;
  useEffect(() => {
    if (!resolvedActor) return;
    const t = setTimeout(() => resolvedRef.current(resolvedActor), CONFIRM_MS);
    return () => clearTimeout(t);
  }, [resolvedActor]);

  const onChange = (value: string) => {
    setTyped(value);
    const want = value.trim();
    latest.current = want;
    if (!want) {
      setHint({ kind: "empty" });
      return;
    }
    setHint({ kind: "partial" });
    void resolve(wax, want, terminalId).then((h) => {
      // Only the answer for what is typed now counts: `RD`'s answer arriving after `X` is dropped.
      if (latest.current === want) setHint(h);
    });
  };

  return (
    // E-01 d19: Escape, the Cancel control and a tap on the backdrop are one act — cancel the action.
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Enter your initials"
      className="fixed inset-0 z-50 grid place-items-center bg-black/40"
      onClick={(e) => { if (e.target === e.currentTarget) cancelRef.current(); }}
    >
      <div className="w-80 rounded-lg bg-background p-4 shadow-lg">
        <p className="text-sm text-muted-foreground">{reason}</p>
        <input
          ref={input}
          aria-label="Initials"
          value={typed}
          autoComplete="off"
          spellCheck={false}
          className="mt-2 w-full rounded-md border px-3 py-2 text-2xl uppercase tracking-widest"
          onChange={(e) => onChange(e.target.value)}
        />
        <p aria-live="polite" className={"mt-2 text-sm " + (hint.kind === "resolved" ? "font-medium" : "text-muted-foreground")}>
          {hint.kind === "empty" && "Type your initials."}
          {hint.kind === "partial" && "Keep typing."}
          {hint.kind === "resolved" && hint.actor.display_name}
          {hint.kind === "fault" && "Those initials could not be checked. Try again."}
        </p>
        <div className="mt-3 flex items-center justify-between">
          <p className="text-xs text-muted-foreground">Esc cancels</p>
          <Button type="button" variant="outline" size="lg" className="min-h-11 px-4" onClick={() => cancelRef.current()}>Cancel</Button>
        </div>
      </div>
    </div>
  );
}
