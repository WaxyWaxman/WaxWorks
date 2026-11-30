import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { makeDeps, renderWith } from "@/test-support/deps";
import { makeWorld, recording } from "@/test-support/world";
import { ShellContext, type ShellValue } from "@/components/shell/shell-context";
import { ManagerLine, useManagerAuthorization } from "./manager-line";

function Area() {
  const [page, setPage] = useState(1);
  const by = useManagerAuthorization();
  return (
    <div>
      <p>Area page {page}</p>
      <p>Authorized by {by?.display_name ?? "the session"}</p>
      <button onClick={() => setPage((p) => p + 1)}>Next page</button>
    </div>
  );
}

function storeShell(terminalId: string): ShellValue {
  return { kind: "store", storeId: "", terminalId, terminalName: "Till 1", staff: null, identify: async () => null, setLapseSuppressed: () => {} };
}

async function press(user: ReturnType<typeof userEvent.setup>, digits: string) {
  for (const d of digits) await user.click(screen.getByRole("button", { name: d }));
}

describe("E-01 d32 — the PIN pad checks a PIN by itself when a Manager or Owner crosses into a manager-locked area; once across it is not re-asked (M-04 d24)", () => {
  it("E-01 d32 — the area does not render before a successful check", async () => {
    const w = await makeWorld();
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: w.storeClient }), (
      <ShellContext.Provider value={storeShell(w.terminalA)}>
        <ManagerLine area="User administration"><Area /></ManagerLine>
      </ShellContext.Provider>
    ));
    expect(screen.queryByText(/Area page/)).toBeNull();
    await press(user, "0000");
    await screen.findByText("No Manager or Owner at this Store has that PIN.");
    expect(screen.queryByText(/Area page/)).toBeNull();
    await press(user, "1234");
    expect(await screen.findByText("Area page 1")).toBeTruthy();
    expect(screen.getByText("Authorized by Mara Manager")).toBeTruthy();
  });

  it("M-04 d24 — navigating inside the area does not re-ask", async () => {
    const w = await makeWorld();
    const rec = recording(w.storeClient);
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: rec.client }), (
      <ShellContext.Provider value={storeShell(w.terminalA)}>
        <ManagerLine area="User administration"><Area /></ManagerLine>
      </ShellContext.Provider>
    ));
    await press(user, "1234");
    await screen.findByText("Area page 1");
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Area page 3")).toBeTruthy();
    expect(screen.queryByLabelText(/PIN, \d of 4 digits/)).toBeNull();
    expect(rec.calls.filter((c) => c.fn === "manager_authorize_pin")).toHaveLength(1);
  });
});

describe("E-01 d26 — a store session always asks for a PIN at the manager-only line; a personal session never asks for a PIN or for initials (E-01 Requirements, d27)", () => {
  it("E-01 d27 — on a personal session the line renders the area at once, with no pad", async () => {
    const w = await makeWorld();
    const rec = recording(w.ownerClient);
    const holder = { user_id: w.owner, display_name: "Olive Owner", role: "owner" as const, initials: null };
    renderWith(makeDeps({ wax: rec.client }), (
      <ShellContext.Provider value={{ kind: "person", holder, storeId: w.storeA, identify: async () => holder }}>
        <ManagerLine area="User administration"><Area /></ManagerLine>
      </ShellContext.Provider>
    ));
    expect(screen.getByText("Area page 1")).toBeTruthy();
    expect(screen.queryByLabelText(/PIN, \d of 4 digits/)).toBeNull();
    expect(screen.queryByRole("button", { name: "1" })).toBeNull();
    await waitFor(() => expect(rec.calls).toHaveLength(0));
  });
});
