// The staff session (lexicon: *session*): an actor and a timer in the browser,
// on top of a store session (A-87; E-01 d17 — "a client-side timer and can be
// nothing else", A-50). It attributes; it never authorizes (E-01 d30).
//
// The lapse measures inactivity (E-01 d4 as amended by M-06 d45, A-50, A-88),
// reads the Store's own setting, defaults to five minutes and is capped by
// nothing (E-01 d13). An Open Sale suppresses it (E-01 d10): the input is here,
// and the E-05 U order wires it to a real Sale at M4.
import type { Actor } from "./actor";

/** M-06 d45's default, store_settings.session_lapse_seconds' column default (A-88). */
export const DEFAULT_LAPSE_SECONDS = 300;

export type EndReason = "lapsed" | "dropped" | "signed_out";

export interface StaffSessionSnapshot {
  actor: Actor | null;
  endedReason: EndReason | null;
  /** On a drop (E-01 d17), who it was — so the shell can say whose session ended. */
  ended: Actor | null;
}

export class StaffSession {
  private snap: StaffSessionSnapshot = { actor: null, endedReason: null, ended: null };
  private lapse: number;
  private suppressed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(options: { lapseSeconds?: number | null } = {}) {
    this.lapse = normalise(options.lapseSeconds);
  }

  get actor(): Actor | null {
    return this.snap.actor;
  }

  get endedReason(): EndReason | null {
    return this.snap.endedReason;
  }

  get lapseSeconds(): number {
    return this.lapse;
  }

  /** For useSyncExternalStore: a new object on every change, the same one otherwise. */
  getSnapshot = (): StaffSessionSnapshot => this.snap;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  open(actor: Actor): void {
    this.set({ actor, endedReason: null, ended: null });
    this.arm();
  }

  /** Any keystroke or touch on the terminal (M-06 d45: it measures inactivity). */
  activity(): void {
    if (this.snap.actor) this.arm();
  }

  /** E-01 d13: whatever the setting holds, as read — no maximum. */
  setLapseSeconds(seconds: number | null | undefined): void {
    this.lapse = normalise(seconds);
  }

  /** E-01 d10: an Open Sale on this terminal holds the lapse off; lifting it restarts the period. */
  setSuppressed(on: boolean): void {
    if (this.suppressed === on) return;
    this.suppressed = on;
    if (on) this.disarm();
    else if (this.snap.actor) this.arm();
  }

  end(reason: EndReason): void {
    this.disarm();
    if (!this.snap.actor) return;
    this.set({ actor: null, endedReason: reason, ended: this.snap.actor });
  }

  private arm(): void {
    this.disarm();
    if (this.suppressed) return;
    this.timer = setTimeout(() => this.end("lapsed"), this.lapse * 1000);
  }

  private disarm(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private set(next: StaffSessionSnapshot): void {
    this.snap = next;
    for (const l of [...this.listeners]) l();
  }
}

function normalise(seconds: number | null | undefined): number {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_LAPSE_SECONDS;
}
