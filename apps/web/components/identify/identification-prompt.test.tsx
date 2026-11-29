import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeDeps, renderWith } from "@/test-support/deps";
import { makeWorld, recording } from "@/test-support/world";
import { IdentificationPrompt } from "./identification-prompt";

async function setup() {
  const w = await makeWorld();
  const rec = recording(w.storeClient);
  const onResolved = vi.fn();
  const onCancel = vi.fn();
  renderWith(
    makeDeps({ wax: rec.client }),
    <IdentificationPrompt terminalId={w.terminalA} reason="Open a new Sale" onResolved={onResolved} onCancel={onCancel} />,
  );
  return { w, rec, onResolved, onCancel, user: userEvent.setup() };
}

describe("E-01 d19 — identification resolves as you type on a full match: no Enter, no OK button, and Escape cancels the action", () => {
  it("E-01 d19 — `J` waits as keep typing; nothing resolves", async () => {
    const { user, onResolved } = await setup();
    await user.type(screen.getByLabelText("Initials"), "J");
    expect(await screen.findByText("Keep typing.")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("E-01 d19 — `JD` resolves with no Enter and confirms with the name, never the letters", async () => {
    const { user, onResolved, w } = await setup();
    await user.type(screen.getByLabelText("Initials"), "jd");
    expect(await screen.findByText("Jo Doe")).toBeTruthy();
    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(onResolved).toHaveBeenCalledWith({ user_id: w.people.JD, display_name: "Jo Doe", role: "employee", initials: "JD" });
    // No Enter was pressed and there is no OK button to press.
    expect(screen.queryByRole("button", { name: /ok|enter|confirm|submit/i })).toBeNull();
  });

  it("E-01 d19 — `RD` and `RDX` are both reachable", async () => {
    const first = await setup();
    await first.user.type(screen.getByLabelText("Initials"), "RD");
    await waitFor(() => expect(first.onResolved).toHaveBeenCalledTimes(1));
    expect(first.onResolved.mock.calls[0]![0].display_name).toBe("Remy Delacroix");
  });

  it("E-01 d19 — `RDX` typed through `RD` resolves to RDX alone", async () => {
    const { user, onResolved } = await setup();
    await user.type(screen.getByLabelText("Initials"), "RDX");
    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(onResolved.mock.calls[0]![0].display_name).toBe("Rex Dunn-Xavier");
    await new Promise((r) => setTimeout(r, 300));
    expect(onResolved).toHaveBeenCalledTimes(1);
  });

  it("E-01 d19 — Escape cancels the action rather than just the dialog", async () => {
    const { user, onCancel, onResolved } = await setup();
    await user.type(screen.getByLabelText("Initials"), "J");
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("E-01 d19 — a Cancel control cancels the action exactly as Escape does", async () => {
    const { user, onCancel, onResolved } = await setup();
    await user.type(screen.getByLabelText("Initials"), "J");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("E-01 d19 — the Cancel control is a tablet-sized target (at least 44 px high), not the small button size", async () => {
    await setup();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel.className).toMatch(/\bmin-h-11\b/);
    expect(cancel.className).not.toMatch(/\bh-7\b/);
  });

  it("E-01 d19 — a tap on the backdrop cancels the action exactly as Escape does; a tap inside the prompt does not", async () => {
    const { user, onCancel, onResolved } = await setup();
    await user.click(screen.getByLabelText("Initials"));
    await user.click(screen.getByText("Open a new Sale"));
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(screen.getByRole("dialog", { name: "Enter your initials" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onResolved).not.toHaveBeenCalled();
  });

  it("E-01 d19 — only active Users resolve: a string that is nobody's resolves to nobody and waits", async () => {
    const { user, onResolved } = await setup();
    await user.type(screen.getByLabelText("Initials"), "ZZ");
    expect(await screen.findByText("Keep typing.")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    expect(onResolved).not.toHaveBeenCalled();
  });
});

describe("E-01 d22 — initials may be as short as one character", () => {
  it("E-01 d22 — `Y` resolves and is never refused as too short", async () => {
    const { user, onResolved } = await setup();
    await user.type(screen.getByLabelText("Initials"), "Y");
    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(onResolved.mock.calls[0]![0].display_name).toBe("Yara");
    expect(screen.queryByText(/too short|at least/i)).toBeNull();
  });

  it("E-01 d22 — `Y` does not shadow `YM`", async () => {
    const { user, onResolved } = await setup();
    await user.type(screen.getByLabelText("Initials"), "YM");
    await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
    expect(onResolved.mock.calls[0]![0].display_name).toBe("Yves Martin");
  });
});

describe("E-01 d25 — on a store session, initials resolve among the people assigned to that Store", () => {
  it("E-01 d25 — the prompt's only source is actor_resolve: no staff list, no picker", async () => {
    const { user, rec, w } = await setup();
    await user.type(screen.getByLabelText("Initials"), "JD");
    await screen.findByText("Jo Doe");
    expect(new Set(rec.calls.map((c) => c.fn))).toEqual(new Set(["actor_resolve"]));
    for (const c of rec.calls) expect(c.args).toEqual(expect.objectContaining({ p_terminal_id: w.terminalA }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByText("Mara Manager")).toBeNull();
  });

  it("E-01 d25 — a person assigned only to Store B resolves to nobody on Store A", async () => {
    const { user, onResolved } = await setup();
    await user.type(screen.getByLabelText("Initials"), "BB");
    expect(await screen.findByText("Keep typing.")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    expect(onResolved).not.toHaveBeenCalled();
    expect(screen.queryByText("Bea Bright")).toBeNull();
  });
});

describe("E-01 d29 — the optional barrier password is retired", () => {
  it("E-01 d29 — the prompt asks initials only: one field, no password", async () => {
    await setup();
    const inputs = screen.getAllByRole("textbox");
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.getAttribute("type")).not.toBe("password");
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });
});
