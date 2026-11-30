import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeDeps, renderWith } from "@/test-support/deps";
import { makeWorld, recording, type World } from "@/test-support/world";
import type { Actor } from "@/lib/session/actor";
import type { ReactNode } from "react";
import { PinPad } from "./pin-pad";

const NOW = new Date("2026-11-29T15:00:00.000Z");

async function setup(options: { staff?: (w: World) => Actor | null; beside?: ReactNode } = {}) {
  const w = await makeWorld({ now: () => NOW });
  const rec = recording(w.storeClient);
  const onAuthorized = vi.fn();
  const staff = options.staff?.(w) ?? null;
  renderWith(makeDeps({ wax: rec.client }), <><PinPad terminalId={w.terminalA} staff={staff} onAuthorized={onAuthorized} />{options.beside}</>);
  return { w, rec, onAuthorized, user: userEvent.setup() };
}

async function press(user: ReturnType<typeof userEvent.setup>, digits: string) {
  for (const d of digits) await user.click(screen.getByRole("button", { name: d }));
}

describe("E-01 d26 — on a store session, a manager-only action is authorized by a four-digit PIN typed on its own; a wrong PIN names nobody", () => {
  it("E-01 d26 — the pad shows no initials step and no password: digits only", async () => {
    await setup();
    expect(screen.queryByLabelText(/initials/i)).toBeNull();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryAllByRole("spinbutton")).toHaveLength(0);
    for (const d of "0123456789") expect(screen.getByRole("button", { name: d })).toBeTruthy();
  });

  it("E-01 d26 — a Manager's PIN authorizes, and the name appears only after success (E-01 d11: both names recorded by the function)", async () => {
    const { user, onAuthorized, w } = await setup();
    await press(user, "1234");
    await waitFor(() => expect(onAuthorized).toHaveBeenCalledTimes(1));
    // A-89 (M-04-U-M1 row 1): the PIN is handed to the manager-only line, held in memory, re-sent on each write.
    expect(onAuthorized).toHaveBeenCalledWith({ user_id: w.people.MM, display_name: "Mara Manager", role: "manager", initials: null }, "1234");
  });

  it("E-01 d26 — a refused PIN's text names no person, and the pad clears", async () => {
    const { user, onAuthorized } = await setup();
    await press(user, "0000");
    expect(await screen.findByText("No Manager or Owner at this Store has that PIN.")).toBeTruthy();
    expect(screen.queryByText(/Mara|Olive|Manager Mara/)).toBeNull();
    expect(screen.getByLabelText("PIN, 0 of 4 digits")).toBeTruthy();
    expect(onAuthorized).not.toHaveBeenCalled();
  });

  it("E-01 d26 — the keyboard's digits work as the buttons do", async () => {
    const { user, onAuthorized } = await setup();
    await user.keyboard("9999");
    await waitFor(() => expect(onAuthorized).toHaveBeenCalledTimes(1));
    expect(onAuthorized.mock.calls[0]![0].display_name).toBe("Olive Owner");
  });
});

describe("A-120 — the pad records the staff session: manager_authorize_pin takes the staff session's actor, null when none is open", () => {
  it("A-120 — the call carries the open staff session's actor and initials", async () => {
    const { user, rec, w } = await setup({ staff: (w) => ({ user_id: w.people.JD, display_name: "Jo Doe", role: "employee", initials: "JD" }) });
    await press(user, "1234");
    await waitFor(() => expect(rec.calls).toHaveLength(1));
    expect(rec.calls[0]).toEqual({
      fn: "manager_authorize_pin",
      args: expect.objectContaining({ p_pin: "1234", p_terminal_id: w.terminalA, p_actor_user_id: w.people.JD, p_actor_initials: "JD" }),
    });
  });

  it("A-120 — with no staff session open, both are null", async () => {
    const { user, rec } = await setup();
    await press(user, "1234");
    await waitFor(() => expect(rec.calls).toHaveLength(1));
    expect(rec.calls[0]!.args).toEqual(expect.objectContaining({ p_actor_user_id: null, p_actor_initials: null }));
  });
});

describe("E-01 d31 — five refused within fifteen minutes close the Store's manager-only line; the refusal says when it reopens and names nobody", () => {
  it("E-01 d31 — the closed refusal renders the reopening time and no name", async () => {
    const { user, onAuthorized } = await setup();
    for (let i = 0; i < 5; i++) {
      await press(user, "0000");
      await screen.findByText("No Manager or Owner at this Store has that PIN.");
    }
    await press(user, "1234");
    const reopens = new Date(NOW.getTime() + 15 * 60_000);
    const time = reopens.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    expect(await screen.findByText(`The manager-only line is closed. It reopens at ${time}.`)).toBeTruthy();
    expect(screen.queryByText(/Mara|Olive/)).toBeNull();
    expect(onAuthorized).not.toHaveBeenCalled();
  });
});

describe("E-01 d38 — a missing PIN is refused without counting", () => {
  it("E-01 d38 — submit is unreachable with fewer than four digits: nothing is sent", async () => {
    const { user, rec } = await setup();
    await press(user, "123");
    await new Promise((r) => setTimeout(r, 50));
    expect(rec.calls).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /submit|ok|enter/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await press(user, "12");
    expect(rec.calls).toHaveLength(0);
    expect(screen.getByLabelText("PIN, 2 of 4 digits")).toBeTruthy();
  });
});

describe("E-01 d29 — the optional barrier password is retired", () => {
  it("E-01 d29 — the line asks a PIN only", async () => {
    await setup();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
    expect(screen.queryByText(/password/i)).toBeNull();
  });
});

describe("E-01 d31 — every refused PIN spends one of the Store's five: the pad takes only digits meant for it", () => {
  it("E-01 d31 — digits typed into another field, such as the identification prompt's initials, never reach the pad", async () => {
    const { user, rec } = await setup({ beside: <div role="dialog" aria-label="Enter your initials"><input aria-label="Initials" /></div> });
    await user.type(screen.getByLabelText("Initials"), "JD2345");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByLabelText("PIN, 0 of 4 digits")).toBeTruthy();
    expect(rec.calls).toHaveLength(0);
  });

  it("E-01 d31 — Backspace in another field leaves the pad's digits alone", async () => {
    const { user } = await setup({ beside: <input aria-label="Note" /> });
    await press(user, "12");
    await user.type(screen.getByLabelText("Note"), "ab{Backspace}{Backspace}");
    expect(screen.getByLabelText("PIN, 2 of 4 digits")).toBeTruthy();
  });

  it("E-01 d31 — with another dialog open over the pad, its keys are that dialog's", async () => {
    const { user, rec } = await setup({ beside: <div role="dialog" aria-label="Other"><button type="button">Focus me</button></div> });
    await user.click(screen.getByRole("button", { name: "Focus me" }));
    await user.keyboard("1234");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByLabelText("PIN, 0 of 4 digits")).toBeTruthy();
    expect(rec.calls).toHaveLength(0);
  });
});
