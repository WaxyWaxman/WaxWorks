// The staff session belongs to the terminal, not to a route group's layout:
// moving from a (till) screen to a (back) screen swaps the group layout, which
// Next does by unmounting one and mounting the other under the root layout.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeDeps, memoryStorage, renderWith, stubReader } from "@/test-support/deps";
import { createFakeAuth } from "@/test-support/fake-auth";
import { makeWorld } from "@/test-support/world";
import TillLayout from "@/app/(till)/layout";
import BackOfficeLayout from "@/app/(back)/layout";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  router.replace.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

async function tillWithSession() {
  const w = await makeWorld();
  const storage = memoryStorage({ [`waxworks.terminal.${w.storeA}`]: JSON.stringify({ terminal_id: w.terminalA, name: "Till 1" }) });
  const auth = createFakeAuth(w.storeClaims);
  const deps = makeDeps({ wax: w.storeClient, auth, reader: stubReader({ lapseSeconds: 600 }), storage });
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  const view = renderWith(deps, <TillLayout><p>Till screen</p></TillLayout>);
  await screen.findByText("Till screen");
  await user.click(screen.getByRole("button", { name: "Start my session" }));
  await user.type(screen.getByLabelText("Initials"), "JD");
  await act(async () => { vi.advanceTimersByTime(200); });
  await waitFor(() => expect(screen.getByLabelText("Staff session").textContent).toBe("Jo Doe"));
  return { view, user, auth, w };
}

describe("M-06 d45 — the staff session stays active on its terminal for the period of inactivity, whichever screen is open (E-01 step 3, d12)", () => {
  it("M-06 d45 — moving from a till screen to a back-office screen and back keeps the staff session", async () => {
    const { view } = await tillWithSession();
    view.rerender(<BackOfficeLayout><p>Back-office screen</p></BackOfficeLayout>);
    await screen.findByText("Back-office screen");
    expect(screen.getByLabelText("Staff session").textContent).toBe("Jo Doe");
    view.rerender(<TillLayout><p>Till screen</p></TillLayout>);
    await screen.findByText("Till screen");
    expect(screen.getByLabelText("Staff session").textContent).toBe("Jo Doe");
  });

  it("E-01 d24 — signing out of the store account still ends the staff session: the next store session starts with no one", async () => {
    const { view, user, auth, w } = await tillWithSession();
    await user.click(screen.getByRole("button", { name: "Sign out of this store account" }));
    await waitFor(() => expect(auth.methods()).toContain("signOut"));
    view.rerender(<TillLayout><p>Till screen again</p></TillLayout>);
    auth.next.signInWithPassword = w.storeClaims;
    expect(await auth.signInWithPassword("store@example.test", "pw")).toEqual({ ok: true });
    await screen.findByText("Till screen again");
    expect(screen.getByLabelText("Staff session").textContent).toBe("No one signed in");
  });
});
