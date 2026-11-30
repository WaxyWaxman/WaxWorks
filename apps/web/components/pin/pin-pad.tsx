"use client";
// The PIN pad at the manager-only line (E-01 step 6, d26, d31, d32, d38; A-120).
// A till component, so a client one (A-2).
//
// - Four digits typed on their own: no initials step (d26), no password (d29).
// - It submits on the fourth digit and has no submit button, so a short PIN can
//   never be sent — a screen defect cannot spend the line's count (d38).
// - A refusal names nobody (d26); a closed line says when it reopens (d31).
// - The call carries the open staff session's actor, or null (A-120).
// - The check is manager_authorize_pin's (d32); every manager-only write checks
//   the PIN again (A-89). This pad authorizes nothing by itself.
import { useCallback, useEffect, useRef, useState } from "react";
import { manager_authorize_pin } from "@waxworks/contracts";
import { refusalOf } from "@/lib/wax/refusal";
import { useDeps } from "@/lib/wax/deps";
import { Button } from "@/components/ui/button";
import type { Actor } from "@/lib/session/actor";

export interface PinPadProps {
  terminalId: string;
  /** The open staff session's actor, or null (A-120). */
  staff: Actor | null;
  /**
   * The PIN that resolved, with whom it named: an M / O write on a store
   * session sends it again, since every manager-only write resolves the PIN
   * itself (A-89, E-01 d32). The manager line holds it for the crossing only.
   */
  onAuthorized(manager: Actor, pin: string): void;
  /** What crossing this line opens — shown above the pad. */
  area?: string;
}

const REFUSED = "No Manager or Owner at this Store has that PIN.";

function closedText(reopensAt: string | undefined): string {
  const at = reopensAt ? new Date(reopensAt) : null;
  if (!at || Number.isNaN(at.getTime())) return "The manager-only line is closed.";
  return `The manager-only line is closed. It reopens at ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
}

export function PinPad({ terminalId, staff, onAuthorized, area }: PinPadProps) {
  const { wax } = useDeps();
  const [digits, setDigits] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Refs, not state, decide whether a press submits: a state updater may run
  // twice (React's strict mode), and a PIN must be sent once.
  const digitsRef = useRef("");
  const busyRef = useRef(false);
  const authorizedRef = useRef(onAuthorized);
  useEffect(() => {
    authorizedRef.current = onAuthorized;
  });

  const show = useCallback((v: string) => {
    digitsRef.current = v;
    setDigits(v);
  }, []);

  const submit = useCallback(async (pin: string) => {
    busyRef.current = true;
    setBusy(true);
    try {
      const m = await manager_authorize_pin(wax, {
        p_pin: pin,
        p_terminal_id: terminalId,
        p_actor_user_id: staff?.user_id ?? null,
        p_actor_initials: staff?.initials ?? null,
      });
      setMessage(null);
      authorizedRef.current({ user_id: m.user_id, display_name: m.display_name, role: m.role, initials: null }, pin);
    } catch (e) {
      const key = refusalOf(e)?.key ?? null;
      if (key === "pin_line_closed") setMessage(closedText(refusalOf(e)?.detail));
      else if (key === "pin_refused") setMessage(REFUSED);
      else setMessage("The PIN could not be checked. Try again.");
    } finally {
      show("");
      busyRef.current = false;
      setBusy(false);
    }
  }, [wax, terminalId, staff, show]);

  const press = useCallback((d: string) => {
    if (busyRef.current) return;
    const cur = digitsRef.current;
    if (cur.length >= 4) return;
    const next = cur + d;
    show(next);
    if (next.length === 4) void submit(next);
  }, [submit, show]);

  // E-01 d31: every refused PIN spends one of the Store's five, so the pad takes
  // a key only when it is meant for the pad — never one typed into a field, nor
  // one pressed inside a dialog the pad is not part of (the identification
  // prompt, whose initials may hold digits: M-04 d13).
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const forThePad = (e: KeyboardEvent): boolean => {
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")) return false;
      const pad = sectionRef.current;
      const dialogs = [...document.querySelectorAll("[role='dialog'], [role='alertdialog'], dialog[open]")];
      return dialogs.every((d) => pad !== null && d.contains(pad));
    };
    const onKey = (e: KeyboardEvent) => {
      if (!forThePad(e)) return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace" && !busyRef.current) show(digitsRef.current.slice(0, -1));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [press, show]);

  return (
    <section ref={sectionRef} aria-label="Manager PIN" className="mx-auto w-72 rounded-lg border p-4">
      <h2 className="text-base font-medium">Manager PIN</h2>
      {area && <p className="text-sm text-muted-foreground">{area} is manager-only.</p>}
      <div aria-label={`PIN, ${digits.length} of 4 digits`} role="status" className="my-3 flex justify-center gap-2">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={"size-3 rounded-full border " + (i < digits.length ? "bg-foreground" : "")} />
        ))}
      </div>
      {message && <p role="alert" className="mb-2 text-sm text-destructive">{message}</p>}
      <div className="grid grid-cols-3 gap-2">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <Button key={d} type="button" variant="outline" className="h-12 text-lg" disabled={busy} onClick={() => press(d)}>{d}</Button>
        ))}
        <Button type="button" variant="outline" className="h-12" onClick={() => show("")}>Clear</Button>
        <Button type="button" variant="outline" className="h-12 text-lg" disabled={busy} onClick={() => press("0")}>0</Button>
      </div>
    </section>
  );
}
