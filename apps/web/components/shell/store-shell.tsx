"use client";
// The shell on a store session (E-01 steps 0–6). A client component: it holds
// the staff session, which is a timer in this browser (A-50, A-87).
//
// - The terminal names itself once (E-01 d2, terminal_register).
// - The staff session opens with initials (step 2) and lapses after the Store's
//   own setting of inactivity, five minutes by default, capped by nothing
//   (d4 as amended by M-06 d45, A-50, A-88; d13). An Open Sale suppresses the
//   lapse (d10) through setLapseSuppressed — E-05 U wires it.
// - Every RERESOLVE_MS it re-reads the lapse setting and re-resolves the actor,
//   dropping the session if actor_resolve no longer names them (d17; M-04 d18).
// - With no session, an attributable act prompts inline and opens nothing (d5);
//   acts other orders mark everyTime prompt regardless (d12, d15).
// - After a lapse nothing is attributed to anyone until the prompt answers
//   (E-01 Requirements).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { refusalOf } from "@/lib/wax/refusal";
import { useDeps } from "@/lib/wax/deps";
import { Button } from "@/components/ui/button";
import type { Claims } from "@/lib/auth/claims";
import type { Actor } from "@/lib/session/actor";
import { reresolve } from "@/lib/session/reresolve";
import { SIGN_IN } from "@/lib/routes";
import { readTerminal, registerTerminal, type Terminal } from "@/lib/terminal/terminal";
import { IdentificationPrompt } from "@/components/identify/identification-prompt";
import { ShellContext, type IdentifyRequest, type ShellValue } from "./shell-context";
import { storeSessionKey, useStaffSessions } from "./staff-sessions";

/**
 * How often the shell re-reads the lapse setting and re-resolves its actor
 * (E-01 d17: "on the cadence it already reads the lapse setting on"). No
 * decision gives the interval; one minute is this order's, and the order's
 * open questions carry it. It bounds d17's accepted interval during which the
 * screen shows a session that can no longer do anything.
 */
export const RERESOLVE_MS = 60_000;

interface Pending {
  req: IdentifyRequest;
  resolve(actor: Actor | null): void;
}

export function StoreShell({ claims, children }: { claims: Claims; children: ReactNode }) {
  const { storage } = useDeps();
  const storeId = claims.store_id ?? "";
  const [terminal, setTerminal] = useState<Terminal | null>(() => readTerminal(storage, storeId));

  if (!terminal) return <TerminalSetup storeId={storeId} onNamed={setTerminal} />;
  return <StaffLayer storeId={storeId} sessionKey={storeSessionKey(claims)} terminal={terminal}>{children}</StaffLayer>;
}

function StaffLayer({ storeId, sessionKey, terminal, children }: { storeId: string; sessionKey: string; terminal: Terminal; children: ReactNode }) {
  const { wax, auth, reader } = useDeps();
  const router = useRouter();
  const sessions = useStaffSessions();
  // Held above the route groups (staff-sessions.tsx): this layout unmounting is
  // a move between screens, not the end of the staff session.
  const session = useMemo(() => sessions.forStore(sessionKey), [sessions, sessionKey]);
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  // M-06 d45 (amending E-01 d4): activity is any keystroke or touch on this terminal.
  useEffect(() => {
    const onActivity = () => session.activity();
    document.addEventListener("keydown", onActivity);
    document.addEventListener("pointerdown", onActivity);
    return () => {
      document.removeEventListener("keydown", onActivity);
      document.removeEventListener("pointerdown", onActivity);
    };
  }, [session]);

  // E-01 d17: the lapse setting and the actor, on one cadence.
  useEffect(() => {
    let live = true;
    const tick = async () => {
      const seconds = await reader.lapseSeconds(storeId).catch(() => null);
      if (!live) return;
      session.setLapseSeconds(seconds);
      const actor = session.actor;
      if (actor && (await reresolve(wax, terminal.terminal_id, actor)) === "dropped" && live && session.actor?.user_id === actor.user_id) {
        session.end("dropped");
      }
    };
    void tick();
    const id = setInterval(() => void tick(), RERESOLVE_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [reader, wax, session, storeId, terminal.terminal_id]);

  const identify = useCallback((req: IdentifyRequest): Promise<Actor | null> => {
    const staff = session.actor;
    if (staff && !req.everyTime && !req.opensSession) return Promise.resolve(staff);
    return new Promise<Actor | null>((resolve) => {
      pendingRef.current?.resolve(null);
      const p = { req, resolve };
      pendingRef.current = p;
      setPending(p);
    });
  }, [session]);

  const settle = (actor: Actor | null) => {
    const p = pendingRef.current;
    if (!p) return;
    pendingRef.current = null;
    setPending(null);
    if (actor && p.req.opensSession) session.open(actor);
    p.resolve(actor);
  };

  const value: ShellValue = useMemo(() => ({
    kind: "store",
    storeId,
    terminalId: terminal.terminal_id,
    terminalName: terminal.name,
    staff: snap.actor,
    identify,
    setLapseSuppressed: (on: boolean) => session.setSuppressed(on),
  }), [storeId, terminal, snap.actor, identify, session]);

  const signOut = async () => {
    sessions.end();
    await auth.signOut();
    router.replace(SIGN_IN);
  };

  return (
    <ShellContext.Provider value={value}>
      <header className="flex items-center gap-3 border-b px-4 py-2 text-sm">
        <span className="font-semibold">Wax Works</span>
        <span>{terminal.name}</span>
        <span aria-label="Staff session" className="font-medium">{snap.actor ? snap.actor.display_name : "No one signed in"}</span>
        {snap.actor
          ? <Button type="button" variant="link" onClick={() => session.end("signed_out")}>End my session</Button>
          : <Button type="button" variant="link" onClick={() => void identify({ reason: "Start your session", opensSession: true })}>Start my session</Button>}
        <Button type="button" variant="link" className="ml-auto" onClick={() => void signOut()}>Sign out of this store account</Button>
      </header>
      {snap.endedReason === "dropped" && snap.ended && (
        <p role="status" className="bg-muted px-4 py-2 text-sm">
          {snap.ended.display_name}&apos;s session has ended: those initials no longer open a session at this Store.
        </p>
      )}
      {snap.endedReason === "lapsed" && <p role="status" className="bg-muted px-4 py-2 text-sm">The session lapsed. Enter initials to continue.</p>}
      <main className="flex-1">{children}</main>
      {pending && (
        <IdentificationPrompt
          terminalId={terminal.terminal_id}
          reason={pending.req.reason}
          onResolved={(a) => settle(a)}
          onCancel={() => settle(null)}
        />
      )}
    </ShellContext.Provider>
  );
}

/** E-01 d2: the first time a store session is opened on this browser, it takes a till name of its own. */
function TerminalSetup({ storeId, onNamed }: { storeId: string; onNamed(t: Terminal): void }) {
  const { wax, storage } = useDeps();
  const [name, setName] = useState("");
  const [initials, setInitials] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      onNamed(await registerTerminal(wax, storage, storeId, { name, initials }));
    } catch (e) {
      const key = refusalOf(e)?.key ?? null;
      setError(key === "not_found" ? "Nobody at this Store has those initials." : key === "invalid_input" ? "Give the terminal a name and your initials." : "The terminal could not be named. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto mt-16 w-96">
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="flex flex-col gap-3">
        <h1 className="text-lg font-semibold">Name this terminal</h1>
        <p className="text-sm text-muted-foreground">A terminal keeps a name of its own for its drawer and its receipts.</p>
        <label className="flex flex-col gap-1 text-sm">
          <span>Till name</span>
          <input className="rounded-md border px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} placeholder="Till 1" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>Your initials</span>
          <input className="rounded-md border px-3 py-2 uppercase" value={initials} autoComplete="off" onChange={(e) => setInitials(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy}>Name this terminal</Button>
      </form>
    </main>
  );
}
