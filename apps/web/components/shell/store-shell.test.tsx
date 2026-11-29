import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { user_deactivate } from "@waxworks/contracts";
import { makeDeps, memoryStorage, renderWith, stubReader } from "@/test-support/deps";
import { createFakeAuth } from "@/test-support/fake-auth";
import { makeWorld, personal, recording, type World } from "@/test-support/world";
import { StoreShell, RERESOLVE_MS } from "./store-shell";
import { useShell } from "./shell-context";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

/** A screen inside the shell with one attributable act, the way E-05's and E-07's will call it. */
function Act({ everyTime = false }: { everyTime?: boolean }) {
  const shell = useShell();
  const [who, setWho] = useState<string>("—");
  return (
    <div>
      <button onClick={async () => setWho((await shell.identify({ reason: "Edit the card", everyTime }))?.display_name ?? "cancelled")}>Attributable act</button>
      <p>Act by {who}</p>
      {shell.kind === "store" && <button onClick={() => shell.setLapseSuppressed(true)}>Open Sale</button>}
    </div>
  );
}

function storageWithTerminal(w: World) {
  return memoryStorage({ [`waxworks.terminal.${w.storeA}`]: JSON.stringify({ terminal_id: w.terminalA, name: "Till 1" }) });
}

async function setup(options: { lapseSeconds?: number | null; storage?: "registered" | "empty" } = {}) {
  const w = await makeWorld();
  const rec = recording(w.storeClient);
  const auth = createFakeAuth(w.storeClaims);
  const reader = stubReader({ lapseSeconds: options.lapseSeconds === undefined ? 60 : options.lapseSeconds });
  const storage = options.storage === "empty" ? memoryStorage() : storageWithTerminal(w);
  const deps = makeDeps({ wax: rec.client, auth, reader, storage });
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  renderWith(deps, <StoreShell claims={w.storeClaims}><Act /></StoreShell>);
  await screen.findByText("Till 1");
  return { w, rec, auth, reader, storage, user };
}

async function openSession(user: ReturnType<typeof userEvent.setup>, initials: string, name: string) {
  await user.click(screen.getByRole("button", { name: "Start my session" }));
  await user.type(screen.getByLabelText("Initials"), initials);
  await act(async () => { vi.advanceTimersByTime(200); });
  await waitFor(() => expect(screen.getByLabelText("Staff session").textContent).toBe(name));
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  router.replace.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("M-06 d45 — the shell's lapse reads the Store's setting, defaults to 5 minutes, and resets on activity (A-50, A-88)", () => {
  it("M-06 d45 — idle past the Store's setting ends the staff session", async () => {
    const { user, reader } = await setup({ lapseSeconds: 60 });
    expect(reader.lapseReads).toBeGreaterThan(0);
    await openSession(user, "JD", "Jo Doe");
    await act(async () => { vi.advanceTimersByTime(61_000); });
    expect(screen.getByLabelText("Staff session").textContent).toBe("No one signed in");
  });

  it("M-06 d45 — activity on the terminal resets it", async () => {
    const { user } = await setup({ lapseSeconds: 60 });
    await openSession(user, "JD", "Jo Doe");
    for (let i = 0; i < 3; i++) {
      await act(async () => { vi.advanceTimersByTime(50_000); });
      await user.keyboard("a");
    }
    expect(screen.getByLabelText("Staff session").textContent).toBe("Jo Doe");
  });

  it("M-06 d45 — with no setting readable the default is 300 s", async () => {
    const { user } = await setup({ lapseSeconds: null });
    await openSession(user, "JD", "Jo Doe");
    await act(async () => { vi.advanceTimersByTime(299_000); });
    expect(screen.getByLabelText("Staff session").textContent).toBe("Jo Doe");
    await act(async () => { vi.advanceTimersByTime(2_000); });
    expect(screen.getByLabelText("Staff session").textContent).toBe("No one signed in");
  });
});

describe("E-01 d10 — an Open Sale suppresses the lapse on its terminal", () => {
  it("E-01 d10 — the shell takes a suppression input: on, idle past the setting does not end the session", async () => {
    const { user } = await setup({ lapseSeconds: 60 });
    await openSession(user, "JD", "Jo Doe");
    await user.click(screen.getByRole("button", { name: "Open Sale" }));
    await act(async () => { vi.advanceTimersByTime(10 * 60_000); });
    expect(screen.getByLabelText("Staff session").textContent).toBe("Jo Doe");
  });
});

describe("E-01 d5 — a lapsed session must never silently reattribute actions to the previous Employee (E-01 Requirements)", () => {
  it("E-01 d5 — after expiry the shell holds no actor and the next attributable act prompts", async () => {
    const { user } = await setup({ lapseSeconds: 60 });
    await openSession(user, "JD", "Jo Doe");
    // Inside the session the act is Jo's without a prompt (E-01 step 4).
    await user.click(screen.getByRole("button", { name: "Attributable act" }));
    await waitFor(() => expect(screen.getByText("Act by Jo Doe")).toBeTruthy());
    expect(screen.queryByRole("dialog")).toBeNull();

    await act(async () => { vi.advanceTimersByTime(61_000); });
    expect(screen.getByLabelText("Staff session").textContent).toBe("No one signed in");
    await user.click(screen.getByRole("button", { name: "Attributable act" }));
    expect(screen.getByRole("dialog", { name: "Enter your initials" })).toBeTruthy();
    expect(screen.getByText("Act by Jo Doe")).toBeTruthy(); // nothing new was attributed to Jo
  });
});

describe("E-01 d17 — a deactivation is enforced at the write path; the shell drops the session when it next re-resolves its actor (M-04 d15, d18)", () => {
  it("E-01 d17 — the fake deactivates the person; at the next re-resolution the shell holds no actor and says so", async () => {
    const { user, w } = await setup({ lapseSeconds: 3_600 });
    await openSession(user, "JD", "Jo Doe");
    await user_deactivate(w.ownerClient, { ...personal(w.owner), p_user_id: w.people.JD });
    expect(screen.getByLabelText("Staff session").textContent).toBe("Jo Doe"); // E-01 d17's accepted interval
    await act(async () => { vi.advanceTimersByTime(RERESOLVE_MS + 10); });
    await waitFor(() => expect(screen.getByLabelText("Staff session").textContent).toBe("No one signed in"));
    expect(screen.getByRole("status").textContent).toContain("Jo Doe's session has ended");
  });

  it("E-01 d17 — an active person's session is kept at re-resolution", async () => {
    const { user, rec } = await setup({ lapseSeconds: 3_600 });
    await openSession(user, "JD", "Jo Doe");
    const before = rec.calls.filter((c) => c.fn === "actor_resolve").length;
    await act(async () => { vi.advanceTimersByTime(RERESOLVE_MS + 10); });
    await waitFor(() => expect(rec.calls.filter((c) => c.fn === "actor_resolve").length).toBe(before + 1));
    expect(screen.getByLabelText("Staff session").textContent).toBe("Jo Doe");
  });
});

describe("E-01 d5 — with no active session, actions requiring attribution prompt for initials inline rather than forcing a full sign-in", () => {
  it("E-01 d5 — inline mode returns the actor for the act; the shell's session state is unchanged", async () => {
    const { user } = await setup();
    await user.click(screen.getByRole("button", { name: "Attributable act" }));
    await user.type(screen.getByLabelText("Initials"), "RD");
    await act(async () => { vi.advanceTimersByTime(200); });
    await waitFor(() => expect(screen.getByText("Act by Remy Delacroix")).toBeTruthy());
    expect(screen.getByLabelText("Staff session").textContent).toBe("No one signed in");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("E-01 d19 — Escape at the inline prompt cancels the act", async () => {
    const { user } = await setup();
    await user.click(screen.getByRole("button", { name: "Attributable act" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByText("Act by cancelled")).toBeTruthy());
  });
});

describe("E-01 d24 — a terminal opens a store session with the store account; sign-out ends it", () => {
  it("E-01 d24 — sign-out ends the store session and returns to sign-in", async () => {
    const { user, auth } = await setup();
    await user.click(screen.getByRole("button", { name: "Sign out of this store account" }));
    await waitFor(() => expect(auth.methods()).toContain("signOut"));
    expect(router.replace).toHaveBeenCalledWith("/sign-in");
  });

  it("E-01 d2 — a store session on an unregistered browser names the terminal first, once (terminal_register)", async () => {
    const w = await makeWorld();
    const rec = recording(w.storeClient);
    const storage = memoryStorage();
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    renderWith(makeDeps({ wax: rec.client, auth: createFakeAuth(w.storeClaims), storage }), (
      <StoreShell claims={w.storeClaims}><Act /></StoreShell>
    ));
    expect(await screen.findByRole("heading", { name: "Name this terminal" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Attributable act" })).toBeNull();
    await user.type(screen.getByLabelText("Till name"), "Till 2");
    await user.type(screen.getByLabelText("Your initials"), "MM");
    await user.click(screen.getByRole("button", { name: "Name this terminal" }));
    expect(await screen.findByText("Till 2")).toBeTruthy();
    expect(rec.calls.filter((c) => c.fn === "terminal_register")).toEqual([
      { fn: "terminal_register", args: expect.objectContaining({ p_name: "Till 2", p_actor_initials: "MM" }) },
    ]);
    expect(screen.getByRole("button", { name: "Attributable act" })).toBeTruthy();
  });
});

describe("E-01 d12 — some actions prompt every time on a store session, session or not", () => {
  it("E-01 d12 — an every-time act prompts even inside a session (the switch other orders' acts set)", async () => {
    const w = await makeWorld();
    const deps = makeDeps({ wax: w.storeClient, auth: createFakeAuth(w.storeClaims), reader: stubReader({ lapseSeconds: 600 }), storage: storageWithTerminal(w) });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    renderWith(deps, <StoreShell claims={w.storeClaims}><Act everyTime /></StoreShell>);
    await screen.findByText("Till 1");
    await openSession(user, "JD", "Jo Doe");
    await user.click(screen.getByRole("button", { name: "Attributable act" }));
    expect(screen.getByRole("dialog", { name: "Enter your initials" })).toBeTruthy();
  });
});
