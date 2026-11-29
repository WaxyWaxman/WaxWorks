"use client";
// The Users area (M-04, M1's part — §8: Add, Deactivate, Assign and Set PIN,
// with Send reset and Re-send invite on a person's row, A-114). It renders
// inside the manager-only line (components/pin/manager-line.tsx), authorised as
// a whole, once (M-04 d24, d31).
//
// What it offers follows who crossed (M-04 d30, d37, d50) and the session
// (M-04 d51, d58); every rule is the write path's as well (A-4) — a screen
// checks first for the person's sake and never instead. A refusal that arrives
// anyway is worded (./wording.ts), never swallowed; one that says the crosser
// no longer qualifies re-locks the line (A-140).
//
// Writes with no Auth half go through the typed wrappers on the composition
// root's WaxClient (conventions §4); Add, Send reset and Re-send invite go
// through their Server Actions (A-91), passed in as `actions`.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  session_select_store, user_assign, user_deactivate, user_set_pin, user_unassign,
  type UserAddInput, type UserInviteResendInput, type UserResetRequestInput,
} from "@waxworks/contracts";
import type { addPerson, resendInvite, Refusal, sendReset } from "@/lib/admin/actions";
import { refusalOf } from "@/lib/wax/refusal";
import { useDeps } from "@/lib/wax/deps";
import type { Person } from "@/lib/wax/reader";
import type { Role } from "@/lib/session/actor";
import { personalHeader } from "@/lib/session/personal-header";
import { useShell } from "@/components/shell/shell-context";
import { useCrossing } from "@/components/pin/manager-line";
import { useManagerHeader } from "@/components/pin/manager-header";
import { Button } from "@/components/ui/button";
import { endsCrossing, wording, type Act } from "./wording";

export interface PeopleActions {
  add(input: UserAddInput): ReturnType<typeof addPerson>;
  sendReset(input: UserResetRequestInput): ReturnType<typeof sendReset>;
  resendInvite(input: UserInviteResendInput): ReturnType<typeof resendInvite>;
}

interface NamedStore {
  store_id: string;
  trading_name: string;
}

type Message = { kind: "alert" | "status"; text: string } | null;

const ROLE_LABEL: Record<Role, string> = { employee: "Employee", manager: "Manager", owner: "Owner" };
const PIN = /^[0-9]{4}$/;
const digits = (v: string) => v.replace(/[^0-9]/g, "");

/** A refusal from a wrapper call, as the Server Actions return theirs. */
function caught(e: unknown): Refusal {
  const r = refusalOf(e);
  return r ? { key: r.key, detail: r.detail ?? null } : { key: "rpc_failed", detail: null };
}

export function UsersArea({ actions }: { actions: PeopleActions }) {
  const shell = useShell();
  const crossing = useCrossing();
  const { wax, reader } = useDeps();
  const header = useManagerHeader("User administration");
  const [people, setPeople] = useState<Person[] | null>(null);
  const [stores, setStores] = useState<NamedStore[]>([]);
  const [failed, setFailed] = useState(false);

  const holderId = shell.kind === "person" ? shell.holder.user_id : null;
  const read = useCallback(() => Promise.all([
    reader.people(),
    // The Stores this session may name: on a personal session the pick's own
    // list — an Owner any active Store, a Manager their own (E-01 d27); on a
    // store session the Store in session, the only Store row it may read (§5).
    holderId
      ? session_select_store(wax, { ...personalHeader(holderId), p_store_id: null }).then((r) => r.stores)
      : reader.stores().then((r) => r.map((s) => ({ store_id: s.store_id, trading_name: s.trading_name }))),
  ]), [reader, wax, holderId]);

  const apply = useCallback(([all, named]: [Person[], NamedStore[]]) => {
    setPeople(all);
    setStores(named);
    setFailed(false);
  }, []);

  const load = useCallback(() => read().then(apply, () => setFailed(true)), [read, apply]);

  useEffect(() => {
    let live = true;
    read().then((d) => live && apply(d), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [read, apply]);

  const by = crossing.by;
  const isOwner = by.role === "owner";
  const byStores = useMemo(() => people?.find((p) => p.user_id === by.user_id)?.store_ids ?? [], [people, by.user_id]);
  const storeName = useCallback((id: string) => stores.find((s) => s.store_id === id)?.trading_name ?? "another Store", [stores]);

  // M-04 d30: a store's till shows that Store's people; a Manager their own Stores'; an Owner everyone.
  const visible = useMemo(() => (people ?? [])
    .filter((p) => (shell.kind === "store" ? p.store_ids.includes(shell.storeId) : isOwner || p.store_ids.some((s) => byStores.includes(s))))
    .sort((a, b) => a.display_name.localeCompare(b.display_name)), [people, shell, isOwner, byStores]);

  /** Words a refusal; re-locks the line where the crossing no longer opens it (A-140). Null once re-locked. */
  const answer = useCallback((act: Act, r: Refusal, subject?: string): string | null => {
    const text = wording(act, r, subject);
    if (endsCrossing(r) && crossing.relock(`${text} Cross the manager-only line again.`)) return null;
    void load();
    return text;
  }, [crossing, load]);

  const ctx: RowContext = { shell: shell.kind, isOwner, byStores, stores, storeName, header, answer, reload: load, actions };

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-4">
      <div>
        <h1 className="text-lg font-semibold">Users</h1>
        <p className="text-sm text-muted-foreground">
          Opened by {by.display_name}. Everything done here is recorded against them{shell.kind === "store" ? ", and against the person whose session it is" : ""}.
        </p>
      </div>
      {failed && <p role="alert" className="text-sm text-destructive">The people of this Organization could not be read. Try again.</p>}
      <AddPerson ctx={ctx} storeId={shell.kind === "store" ? shell.storeId : null} />
      {people === null && !failed ? <p className="text-sm text-muted-foreground">Loading…</p> : (
        <div className="flex flex-col gap-3" aria-label="People">
          {visible.map((p) => <PersonRow key={p.user_id} p={p} ctx={ctx} />)}
        </div>
      )}
    </main>
  );
}

interface RowContext {
  shell: "store" | "person";
  isOwner: boolean;
  byStores: string[];
  stores: NamedStore[];
  storeName(id: string): string;
  header: ReturnType<typeof useManagerHeader>;
  answer(act: Act, r: Refusal, subject?: string): string | null;
  reload(): Promise<void>;
  actions: PeopleActions;
}

// ── Add ──────────────────────────────────────────────────────────────────────

function AddPerson({ ctx, storeId }: { ctx: RowContext; storeId: string | null }) {
  // M-04 d30: a Manager adds Employees only; M-04 d58: at the till, Add creates Employees only.
  const roles: Role[] = ctx.shell === "store" || !ctx.isOwner ? ["employee"] : ["employee", "manager", "owner"];
  // M-04 d30: a Manager adds at their own Stores; an Owner anywhere. At the till the Store in session, ticked.
  const offered = ctx.shell === "store" ? ctx.stores.filter((s) => s.store_id === storeId)
    : ctx.stores.filter((s) => ctx.isOwner || ctx.byStores.includes(s.store_id));
  const [name, setName] = useState("");
  const [initials, setInitials] = useState("");
  const [role, setRole] = useState<Role>("employee");
  const [ticked, setTicked] = useState<string[]>(storeId ? [storeId] : []);
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const [resend, setResend] = useState<{ user_id: string; name: string } | null>(null);

  // M-04 d35: a Manager, or an Owner who holds a Store, holds a PIN; M-04 d28: an Employee none.
  const needsPin = role === "manager" || (role === "owner" && ticked.length > 0);
  const needsEmail = role !== "employee"; // M-04 d29, d36
  const valid = name.trim() !== ""
    && (ticked.length === 0 || initials.trim() !== "") // M-04 d34
    && (role === "owner" || ticked.length > 0) // M-04 d27
    && (!needsEmail || email.trim() !== "")
    && (!needsPin || PIN.test(pin)); // M-04 d28: exactly four digits

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setMessage(null);
    setResend(null);
    const typedPin = needsPin ? pin : null;
    setPin(""); // M-04 d28: a PIN is never kept after submit
    try {
      const h = await ctx.header();
      if (!h) return;
      const added = name.trim();
      const r = await ctx.actions.add({
        ...h, p_display_name: added, p_initials: initials.trim() ? initials : null, p_role: role,
        p_email: email.trim() ? email.trim() : null, p_store_ids: ticked, p_pin: typedPin,
      });
      if (!r.ok) {
        const text = ctx.answer("add", r.refusal);
        if (text) setMessage({ kind: "alert", text });
        return;
      }
      setName("");
      setInitials("");
      setEmail("");
      setRole("employee");
      setTicked(storeId ? [storeId] : []);
      void ctx.reload();
      if (r.invite === "none") setMessage({ kind: "status", text: `Added ${added}.` });
      else if (r.invite === "sent") setMessage({ kind: "status", text: `Added ${added}. An invite was sent.` });
      else if (r.invite === "unusable") setMessage({ kind: "status", text: `${added} was added, but that email address cannot be used for an invite.` });
      else {
        // A-91's accepted consequence: the person exists with no Auth user, and the invite is re-sendable.
        setMessage({ kind: "status", text: `${added} was added, but the invite email did not go.` });
        if (ctx.isOwner) setResend({ user_id: r.user_id, name: added });
      }
    } finally {
      setBusy(false);
    }
  };

  const again = async () => {
    if (!resend) return;
    const h = await ctx.header();
    if (!h) return;
    const r = await ctx.actions.resendInvite({ ...h, p_user_id: resend.user_id });
    if (!r.ok) {
      const text = ctx.answer("resendInvite", r.refusal, resend.name);
      if (text) setMessage({ kind: "alert", text });
      return;
    }
    setMessage({ kind: "status", text: r.invite === "sent" ? "The invite was sent again." : r.invite === "unusable" ? "That email address cannot be used for an invite." : "The invite email did not go. Try again." });
    if (r.invite === "sent") setResend(null);
  };

  return (
    <form aria-label="Add a person" className="flex flex-col gap-3 rounded-lg border p-4" onSubmit={(e) => void submit(e)}>
      <h2 className="text-base font-medium">Add a person</h2>
      <label className="flex flex-col gap-1 text-sm">
        <span>Name</span>
        <input className="rounded-md border px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>Initials</span>
        <input className="rounded-md border px-3 py-2 uppercase" value={initials} onChange={(e) => setInitials(e.target.value)} autoComplete="off" />
      </label>
      {roles.length === 1 ? (
        <p className="text-sm">Role: <span>{ROLE_LABEL[roles[0]!]}</span></p>
      ) : (
        <fieldset className="flex gap-3 text-sm">
          <legend className="mb-1">Role</legend>
          {roles.map((r) => (
            <label key={r} className="flex items-center gap-1">
              <input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} />
              {ROLE_LABEL[r]}
            </label>
          ))}
        </fieldset>
      )}
      <fieldset className="flex flex-wrap gap-3 text-sm">
        <legend className="mb-1">Stores</legend>
        {offered.map((s) => (
          <label key={s.store_id} className="flex items-center gap-1">
            <input type="checkbox" checked={ticked.includes(s.store_id)}
              onChange={(e) => setTicked((t) => (e.target.checked ? [...t, s.store_id] : t.filter((x) => x !== s.store_id)))} />
            {s.trading_name}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1 text-sm">
        <span>{needsEmail ? "Email" : "Email (optional)"}</span>
        <input className="rounded-md border px-3 py-2" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
      </label>
      {needsPin && (
        <label className="flex flex-col gap-1 text-sm">
          <span>PIN</span>
          <input className="rounded-md border px-3 py-2 tracking-widest" type="password" inputMode="numeric" autoComplete="off"
            value={pin} onChange={(e) => setPin(digits(e.target.value))} />
        </label>
      )}
      {message && <p role={message.kind} className={"text-sm " + (message.kind === "alert" ? "text-destructive" : "")}>{message.text}</p>}
      {resend && <Button type="button" variant="outline" className="self-start" onClick={() => void again()}>Re-send invite to {resend.name}</Button>}
      <Button type="submit" className="self-start" disabled={!valid || busy}>Add</Button>
    </form>
  );
}

// ── A person's row ───────────────────────────────────────────────────────────

function PersonRow({ p, ctx }: { p: Person; ctx: RowContext }) {
  const [message, setMessage] = useState<Message>(null);
  const [confirming, setConfirming] = useState(false);
  const [settingPin, setSettingPin] = useState(false);
  const [pin, setPin] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const { wax } = useDeps();

  const shares = p.store_ids.some((s) => ctx.byStores.includes(s));
  // M-04 d30, d37: a Manager deactivates an Employee who shares any one of their Stores; anything else is Owner-only.
  const canDeactivate = p.role === "employee" ? ctx.isOwner || shares : ctx.isOwner;
  // M-04 d30, d37: assignment stays at a Manager's own Stores, for Employees only.
  const canAssign = p.role === "employee" || ctx.isOwner;
  const assignable = canAssign ? ctx.stores.filter((s) => !p.store_ids.includes(s.store_id) && (ctx.isOwner || ctx.byStores.includes(s.store_id))) : [];
  const unassignable = canAssign ? p.store_ids.filter((s) => ctx.isOwner || ctx.byStores.includes(s)) : [];
  // M-04 d51: never at the till; M-04 d28: never an Employee; M-04 d50: an Owner any Manager's or Owner's, a Manager a Manager's who shares a Store.
  const canSetPin = ctx.shell === "person" && p.role !== "employee" && (ctx.isOwner || (p.role === "manager" && shares));
  // A-114: Owner-only, on a Manager's or Owner's row.
  const canLink = ctx.isOwner && p.role !== "employee";
  // M-04 d54: what cannot apply to a deactivated person is greyed out.
  const off = !p.active;
  const selected = assignable.some((s) => s.store_id === target) ? target : (assignable[0]?.store_id ?? "");

  const run = async (act: Act, call: (h: NonNullable<Awaited<ReturnType<RowContext["header"]>>>) => Promise<Message | Refusal>) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const h = await ctx.header();
      if (!h) return;
      const out = await call(h);
      if (out && "key" in out) {
        const text = ctx.answer(act, out, p.display_name);
        if (text) setMessage({ kind: "alert", text });
        return;
      }
      setMessage(out);
      void ctx.reload();
    } finally {
      setBusy(false);
    }
  };

  const wrapper = (act: Act, call: (h: NonNullable<Awaited<ReturnType<RowContext["header"]>>>) => Promise<unknown>, done: string) =>
    run(act, async (h) => {
      try {
        await call(h);
        return { kind: "status", text: done };
      } catch (e) {
        return caught(e);
      }
    });

  const deactivate = () => {
    setConfirming(false);
    void wrapper("deactivate", (h) => user_deactivate(wax, { ...h, p_user_id: p.user_id }), `${p.display_name} is deactivated.`);
  };

  const savePin = () => {
    const typed = pin;
    setPin(""); // M-04 d28: never kept after submit
    void run("setPin", async (h) => {
      try {
        await user_set_pin(wax, { ...h, p_user_id: p.user_id, p_pin: typed });
        setSettingPin(false);
        return { kind: "status", text: "PIN set." };
      } catch (e) {
        return caught(e);
      }
    });
  };

  const reset = () => void run("sendReset", async (h) => {
    const r = await ctx.actions.sendReset({ ...h, p_user_id: p.user_id });
    if (!r.ok) return r.refusal;
    return r.sent ? { kind: "status", text: "A re-enrolment link was sent." } : { kind: "alert", text: "The link did not go. Try again." };
  });

  const reinvite = () => void run("resendInvite", async (h) => {
    const r = await ctx.actions.resendInvite({ ...h, p_user_id: p.user_id });
    if (!r.ok) return r.refusal;
    return r.invite === "sent" ? { kind: "status", text: "The invite was sent again." }
      : r.invite === "unusable" ? { kind: "alert", text: "That email address cannot be used for an invite." }
      : { kind: "alert", text: "The invite email did not go. Try again." };
  });

  return (
    <section aria-label={p.display_name} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-medium">{p.display_name}</span>
        {p.initials && <span className="font-mono">{p.initials}</span>}
        <span className="text-muted-foreground">{p.active ? ROLE_LABEL[p.role] : "Deactivated"}</span>
        <span className="text-muted-foreground">{p.store_ids.length ? p.store_ids.map(ctx.storeName).join(", ") : "No Store"}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canDeactivate && !confirming && <Button type="button" variant="outline" size="sm" disabled={off || busy} onClick={() => setConfirming(true)}>Deactivate</Button>}
        {canSetPin && !settingPin && <Button type="button" variant="outline" size="sm" disabled={off || busy} onClick={() => setSettingPin(true)}>Set PIN</Button>}
        {canLink && <Button type="button" variant="outline" size="sm" disabled={off || busy} onClick={reset}>Send reset</Button>}
        {canLink && <Button type="button" variant="outline" size="sm" disabled={off || busy} onClick={reinvite}>Re-send invite</Button>}
        {unassignable.map((s) => (
          <Button key={s} type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => void wrapper("unassign", (h) => user_unassign(wax, { ...h, p_user_id: p.user_id, p_store_id: s }), `Unassigned from ${ctx.storeName(s)}.`)}>
            Unassign from {ctx.storeName(s)}
          </Button>
        ))}
        {assignable.length > 0 && (
          <>
            <select aria-label="Assign to a Store" className="rounded-md border px-2 py-1" value={selected} onChange={(e) => setTarget(e.target.value)}>
              {assignable.map((s) => <option key={s.store_id} value={s.store_id}>{s.trading_name}</option>)}
            </select>
            <Button type="button" variant="outline" size="sm" disabled={busy || !selected}
              onClick={() => void wrapper("assign", (h) => user_assign(wax, { ...h, p_user_id: p.user_id, p_store_id: selected }), `Assigned to ${ctx.storeName(selected)}.`)}>
              Assign
            </Button>
          </>
        )}
      </div>
      {confirming && (
        <div className="flex flex-wrap items-center gap-2">
          <span>Deactivate {p.display_name}? Their access ends at once; their history stays.</span>
          <Button type="button" variant="destructive" size="sm" onClick={deactivate}>Confirm deactivation</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>Cancel</Button>
        </div>
      )}
      {settingPin && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (PIN.test(pin)) savePin(); }}>
          <label className="flex flex-col gap-1">
            <span>New PIN</span>
            <input className="w-24 rounded-md border px-2 py-1 tracking-widest" type="password" inputMode="numeric" autoComplete="off"
              value={pin} onChange={(e) => setPin(digits(e.target.value))} />
          </label>
          <Button type="submit" size="sm" disabled={!PIN.test(pin) || busy}>Save PIN</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => { setPin(""); setSettingPin(false); }}>Cancel</Button>
        </form>
      )}
      {message && <p role={message.kind} className={message.kind === "alert" ? "text-destructive" : ""}>{message.text}</p>}
    </section>
  );
}
