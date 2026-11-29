"use client";
// E-01 d41 with A-149: an Owner whose initials or PIN were cleared at a System
// Administrator's recovery (S-01 d10, M-04 d63) reaches nothing until both are
// set. Held here, by the personal-session shell, before every route — Create
// Store and the Organization screen included.
//
// The two forms are minimal Correct (user_correct, M-04 d22) and Set PIN
// (user_set_pin, M-04 d28, d41, d62) on the Owner themselves; M-04-U-M1 may
// replace or reuse them (settled at this order's approval). Both are refused
// on a clash exactly as always (M-04 d13, d32).
import { useState } from "react";
import { ContractError, user_correct, user_set_pin } from "@waxworks/contracts";
import { useDeps } from "@/lib/wax/deps";
import { Button } from "@/components/ui/button";

const header = (user_id: string) => ({ p_actor_user_id: user_id, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null });

export function OwnerSetup({ userId, needsInitials, needsPin, onDone, onSignOut }: {
  userId: string;
  needsInitials: boolean;
  needsPin: boolean;
  onDone(): void;
  /** E-01 d27: a personal session has no lapse, so an Owner stuck on a clash can still leave. */
  onSignOut(): void;
}) {
  const { wax } = useDeps();
  const [initialsDone, setInitialsDone] = useState(!needsInitials);
  const [pinDone, setPinDone] = useState(!needsPin);
  const [initials, setInitials] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const finish = (i: boolean, p: boolean) => {
    if (i && p) onDone();
  };

  const saveInitials = async () => {
    setError(null);
    try {
      await user_correct(wax, { ...header(userId), p_user_id: userId, p_initials: initials });
      setInitialsDone(true);
      finish(true, pinDone);
    } catch (e) {
      const c = e instanceof ContractError ? e : null;
      setError(c?.key === "initials_clash" ? `Those initials are held at one of your Stores by ${c.detail ?? "someone else"}.`
        : c?.key === "invalid_input" ? "Type your initials." : "Your initials could not be saved. Try again.");
    }
  };

  const savePin = async () => {
    setError(null);
    try {
      await user_set_pin(wax, { ...header(userId), p_user_id: userId, p_pin: pin });
      setPinDone(true);
      finish(initialsDone, true);
    } catch (e) {
      const key = e instanceof ContractError ? e.key : null;
      setPin("");
      setError(key === "pin_clash" ? "Another Manager or Owner at one of your Stores holds that PIN."
        : key === "pin_required" ? "Choose a different PIN."
        : key === "invalid_input" ? "A PIN is four digits." : "Your PIN could not be saved. Try again.");
    }
  };

  return (
    <main className="mx-auto mt-16 flex w-96 flex-col gap-4">
      <h1 className="text-lg font-semibold">Set your initials and PIN</h1>
      <p className="text-sm text-muted-foreground">Your initials or PIN were cleared when your access was restored. Set both before anything else.</p>
      {needsInitials && (initialsDone ? <p className="text-sm">Initials set.</p> : (
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void saveInitials(); }}>
          <label className="flex flex-col gap-1 text-sm">
            <span>Your initials</span>
            <input className="rounded-md border px-3 py-2 uppercase" value={initials} autoComplete="off" onChange={(e) => setInitials(e.target.value)} />
          </label>
          <button type="submit" className="rounded-md bg-primary px-3 py-2 text-primary-foreground">Save initials</button>
        </form>
      ))}
      {needsPin && (pinDone ? <p className="text-sm">PIN set.</p> : (
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void savePin(); }}>
          <label className="flex flex-col gap-1 text-sm">
            <span>New PIN</span>
            <input className="rounded-md border px-3 py-2 tracking-widest" type="password" inputMode="numeric" maxLength={4} autoComplete="off"
              value={pin} onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ""))} />
          </label>
          <button type="submit" className="rounded-md bg-primary px-3 py-2 text-primary-foreground">Save PIN</button>
        </form>
      ))}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="button" variant="outline" className="self-start" onClick={onSignOut}>Sign out</Button>
    </main>
  );
}
