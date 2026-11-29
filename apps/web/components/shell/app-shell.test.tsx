import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { organization_create, RpcRefusal, type WaxClient } from "@waxworks/contracts";
import { createFakeClient } from "@waxworks/contracts/fake";
import { makeDeps, renderWith, stubReader } from "@/test-support/deps";
import { claims, createFakeAuth } from "@/test-support/fake-auth";
import { makeWorld, personSession, recording, type World } from "@/test-support/world";
import type { Me, Reader } from "@/lib/wax/reader";
import { ManagerLine } from "@/components/pin/manager-line";
import { AppShell } from "./app-shell";
import { useShell } from "./shell-context";
import { CREATE_STORE } from "@/lib/routes";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function Screen() {
  const shell = useShell();
  const [who, setWho] = useState("—");
  return (
    <div>
      <p>Store-scoped screen</p>
      <button onClick={async () => setWho((await shell.identify({ reason: "Open a new Sale", everyTime: true }))?.display_name ?? "cancelled")}>New sale</button>
      <p>Act by {who}</p>
      <ManagerLine area="User administration"><p>Inside the manager-only area</p></ManagerLine>
    </div>
  );
}

const ownerMe = (w: World, over: Partial<Me> = {}): Me => ({ user_id: w.owner, display_name: "Olive Owner", role: "owner", initials: "OO", store_count: 1, ...over });

function readerFor(me: Me | null, pinHeld: boolean | null = true): Reader & { lapseReads: number } {
  return stubReader({ me, pinHeld, lapseSeconds: 60 });
}

beforeEach(() => {
  router.replace.mockClear();
});

describe("E-01 d27 — a personal session never asks for a PIN or for initials (E-01 Requirements, d26)", () => {
  it("E-01 d27 — on a personal session neither the prompt nor the pad renders at any line", async () => {
    const w = await makeWorld();
    const auth = createFakeAuth({ ...w.ownerClaims, store_id: w.storeA });
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: w.ownerClient.withSession(personSession(w.org_id, w.owner, w.storeA)), auth, reader: readerFor(ownerMe(w)) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByText("Inside the manager-only area")).toBeTruthy();
    expect(screen.queryByLabelText(/PIN, \d of 4 digits/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "New sale" }));
    await waitFor(() => expect(screen.getByText("Act by Olive Owner")).toBeTruthy());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByLabelText("Initials")).toBeNull();
  });
});

describe("E-01 d27 — a Manager or Owner picks a Store and may switch; the pick is shown in the shell; nothing lapses", () => {
  it("E-01 d27 — the picker lists what the fake reaches: an Owner any active Store", async () => {
    const w = await makeWorld();
    renderWith(makeDeps({ wax: w.ownerClient, auth: createFakeAuth(w.ownerClaims), reader: readerFor(ownerMe(w)) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByRole("heading", { name: "Which Store?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Hot Wax/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Cold Wax/ })).toBeTruthy();
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
  });

  it("E-01 d27 — a Manager is offered the Stores they are assigned to", async () => {
    const w = await makeWorld();
    const mm = w.fake.withSession(personSession(w.org_id, w.people.MM, null));
    const me: Me = { user_id: w.people.MM, display_name: "Mara Manager", role: "manager", initials: "MM", store_count: 1 };
    renderWith(makeDeps({ wax: mm, auth: createFakeAuth(claims({ principal: "person", org_id: w.org_id, user_id: w.people.MM })), reader: readerFor(me) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByRole("button", { name: /Hot Wax/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Cold Wax/ })).toBeNull();
  });

  it("E-01 d27 — picking is session_select_store then a refreshed token; the pick shows in the shell", async () => {
    const w = await makeWorld();
    const rec = recording(w.ownerClient);
    const auth = createFakeAuth(w.ownerClaims);
    auth.next.refresh = { ...w.ownerClaims, store_id: w.storeA };
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: rec.client, auth, reader: readerFor(ownerMe(w)) }), <AppShell storeScoped><Screen /></AppShell>);
    await user.click(await screen.findByRole("button", { name: /Hot Wax/ }));
    expect(await screen.findByText("Store-scoped screen")).toBeTruthy();
    expect(screen.getByLabelText("Store in session").textContent).toBe("Hot Wax · as yourself");
    expect(rec.calls.filter((c) => c.fn === "session_select_store").map((c) => c.args.p_store_id)).toEqual([null, w.storeA]);
    expect(auth.methods()).toEqual(["refresh"]);
  });

  it("E-01 d27 — a switch is one act, not a sign-out", async () => {
    const w = await makeWorld();
    const rec = recording(w.ownerClient);
    const auth = createFakeAuth({ ...w.ownerClaims, store_id: w.storeA });
    auth.next.refresh = { ...w.ownerClaims, store_id: w.storeB };
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: rec.client, auth, reader: readerFor(ownerMe(w)) }), <AppShell storeScoped><Screen /></AppShell>);
    await screen.findByText("Store-scoped screen");
    await user.click(screen.getByRole("button", { name: "Switch Store" }));
    await user.click(screen.getByRole("button", { name: /Cold Wax/ }));
    await waitFor(() => expect(screen.getByLabelText("Store in session").textContent).toBe("Cold Wax · as yourself"));
    expect(auth.methods()).not.toContain("signOut");
    expect(auth.methods()).toEqual(["refresh"]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("E-01 d27 — no lapse runs on a personal session", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const w = await makeWorld();
      const reader = readerFor(ownerMe(w));
      renderWith(makeDeps({ wax: w.ownerClient, auth: createFakeAuth({ ...w.ownerClaims, store_id: w.storeA }), reader }), (
        <AppShell storeScoped><Screen /></AppShell>
      ));
      await screen.findByText("Store-scoped screen");
      await act(async () => { vi.advanceTimersByTime(8 * 60 * 60_000); });
      expect(screen.getByText("Store-scoped screen")).toBeTruthy();
      expect(screen.getByLabelText("Store in session").textContent).toBe("Hot Wax · as yourself");
      expect(reader.lapseReads).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("O-01 d8 — a closed Store is not offered in any Store pick, and a pick of one is refused not_found", () => {
  // The fake has no act that closes a Store, so this client stands for the
  // database as O-01 d8 has it: the list holds active Stores only, and a pick
  // of the closed one is refused not_found.
  function closedStoreClient(w: World): WaxClient {
    return {
      async rpc(fn, args) {
        if (fn === "session_select_store" && args.p_store_id === w.storeB) throw new RpcRefusal(fn, "WX404", "not_found");
        const out = (await w.ownerClient.rpc(fn, args)) as { selected_store_id: string | null; stores: { store_id: string; trading_name: string }[] };
        return fn === "session_select_store" ? { ...out, stores: out.stores.filter((s) => s.store_id !== w.storeB) } : out;
      },
    };
  }

  it("O-01 d8 — the picker lists active Stores only", async () => {
    const w = await makeWorld();
    renderWith(makeDeps({ wax: closedStoreClient(w), auth: createFakeAuth(w.ownerClaims), reader: readerFor(ownerMe(w)) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByRole("button", { name: /Hot Wax/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Cold Wax/ })).toBeNull();
  });

  it("O-01 d8 — a forced pick of a closed Store renders the refusal", async () => {
    const w = await makeWorld();
    const { StorePicker } = await import("./store-picker");
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: closedStoreClient(w), auth: createFakeAuth(w.ownerClaims), reader: readerFor(ownerMe(w)) }), (
      <StorePicker holderId={w.owner} stores={[{ store_id: w.storeA, trading_name: "Hot Wax" }, { store_id: w.storeB, trading_name: "Cold Wax" }]} current={null} onPicked={() => {}} />
    ));
    await user.click(screen.getByRole("button", { name: /Cold Wax/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("That Store cannot be picked: it is closed, or not one of yours.");
  });
});

describe("E-01 d40 — when a Manager is unassigned from the Store their personal session has picked, their next session asks them to pick", () => {
  it("E-01 d40 — a session whose claims carry no Store opens on the picker, not an empty Store", async () => {
    const w = await makeWorld();
    const mm = w.fake.withSession(personSession(w.org_id, w.people.MM, null));
    const me: Me = { user_id: w.people.MM, display_name: "Mara Manager", role: "manager", initials: "MM", store_count: 1 };
    renderWith(makeDeps({ wax: mm, auth: createFakeAuth(claims({ principal: "person", org_id: w.org_id, user_id: w.people.MM })), reader: readerFor(me) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByRole("heading", { name: "Which Store?" })).toBeTruthy();
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
    expect(screen.queryByLabelText("Store in session")).toBeNull();
  });
});

describe("E-01 d36 — an Owner whose Organization has no Store lands on Create Store; nothing Store-scoped is reachable", () => {
  async function freshOrg() {
    const SYS = "00000000-0000-4000-8000-0000000000bb";
    const fake = createFakeClient({ session: { principal: "sysadmin", org_id: null, store_id: null, user_id: null, terminal_id: null, auth_uid: SYS }, sysadmins: [{ auth_user_id: SYS, name: "S" }] });
    const { org_id, owner_user_id } = await organization_create(fake, { p_actor_user_id: SYS, p_name: "New Org", p_owner_name: "Nia New", p_owner_email: "nia@wx.test" });
    const client = fake.withSession(personSession(org_id, owner_user_id, null));
    const me: Me = { user_id: owner_user_id, display_name: "Nia New", role: "owner", initials: null, store_count: 0 };
    return { client, me, c: claims({ principal: "person", org_id, user_id: owner_user_id }) };
  }

  it("E-01 d36 — a Store-scoped route refuses with no pick and lands on the Create Store route", async () => {
    const o = await freshOrg();
    renderWith(makeDeps({ wax: o.client, auth: createFakeAuth(o.c), reader: readerFor(o.me, null) }), <AppShell storeScoped><Screen /></AppShell>);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(CREATE_STORE));
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Which Store?" })).toBeNull();
  });

  it("E-01 d36 — a route that is not Store-scoped (Create Store itself) renders", async () => {
    const o = await freshOrg();
    renderWith(makeDeps({ wax: o.client, auth: createFakeAuth(o.c), reader: readerFor(o.me, null) }), (
      <AppShell storeScoped={false}><p>Create Store landing</p></AppShell>
    ));
    expect(await screen.findByText("Create Store landing")).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("E-01 d41 — an Owner with no Store assignment never meets the forced step", async () => {
    const o = await freshOrg();
    renderWith(makeDeps({ wax: o.client, auth: createFakeAuth(o.c), reader: readerFor(o.me, false) }), (
      <AppShell storeScoped={false}><p>Create Store landing</p></AppShell>
    ));
    expect(await screen.findByText("Create Store landing")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Set your initials and PIN" })).toBeNull();
  });
});

describe("E-01 d41 — an Owner whose initials or PIN were cleared reaches nothing until both are set (A-149)", () => {
  it("E-01 d41 — with initials missing, every route renders the forced step; once both are set the session continues", async () => {
    const w = await makeWorld();
    const rec = recording(w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)));
    const reader = readerFor(ownerMe(w, { initials: null }), false);
    const user = userEvent.setup();
    const deps = makeDeps({ wax: rec.client, auth: createFakeAuth({ ...w.ownerClaims, store_id: w.storeA }), reader });
    const { unmount } = renderWith(deps, <AppShell storeScoped={false}><p>Organization screen</p></AppShell>);
    expect(await screen.findByRole("heading", { name: "Set your initials and PIN" })).toBeTruthy();
    expect(screen.queryByText("Organization screen")).toBeNull();
    unmount();

    renderWith(deps, <AppShell storeScoped><Screen /></AppShell>);
    expect(await screen.findByRole("heading", { name: "Set your initials and PIN" })).toBeTruthy();
    expect(screen.queryByText("Store-scoped screen")).toBeNull();

    await user.type(screen.getByLabelText("Your initials"), "OL");
    await user.click(screen.getByRole("button", { name: "Save initials" }));
    await screen.findByText("Initials set.");
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
    await user.type(screen.getByLabelText("New PIN"), "4321");
    await user.click(screen.getByRole("button", { name: "Save PIN" }));
    expect(await screen.findByText("Store-scoped screen")).toBeTruthy();

    expect(rec.calls.map((c) => c.fn)).toEqual(expect.arrayContaining(["user_correct", "user_set_pin"]));
    const correct = rec.calls.find((c) => c.fn === "user_correct")!;
    expect(correct.args).toEqual(expect.objectContaining({ p_actor_user_id: w.owner, p_user_id: w.owner, p_initials: "OL", p_actor_initials: null, p_terminal_id: null, p_manager_pin: null }));
    expect(w.fake.inspect().users.find((u) => u.user_id === w.owner)!.initials).toBe("OL");
  });

  it("E-01 d41 — with the PIN missing (as the reader reports it), the forced step asks for the PIN only", async () => {
    const w = await makeWorld();
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), auth: createFakeAuth({ ...w.ownerClaims, store_id: w.storeA }), reader: readerFor(ownerMe(w), false) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByRole("heading", { name: "Set your initials and PIN" })).toBeTruthy();
    expect(screen.queryByLabelText("Your initials")).toBeNull();
    await user.type(screen.getByLabelText("New PIN"), "4321");
    await user.click(screen.getByRole("button", { name: "Save PIN" }));
    expect(await screen.findByText("Store-scoped screen")).toBeTruthy();
  });

  it("M-04 d13 — a clashing initials answer is refused as always, naming the holder", async () => {
    const w = await makeWorld();
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), auth: createFakeAuth({ ...w.ownerClaims, store_id: w.storeA }), reader: readerFor(ownerMe(w, { initials: null }), true) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    await user.type(await screen.findByLabelText("Your initials"), "JD");
    await user.click(screen.getByRole("button", { name: "Save initials" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Those initials are held at one of your Stores by Jo Doe.");
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
  });

  it("M-04 d32 — a clashing PIN is refused naming nobody", async () => {
    const w = await makeWorld();
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), auth: createFakeAuth({ ...w.ownerClaims, store_id: w.storeA }), reader: readerFor(ownerMe(w), false) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    await user.type(await screen.findByLabelText("New PIN"), "1234");
    await user.click(screen.getByRole("button", { name: "Save PIN" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Another Manager or Owner at one of your Stores holds that PIN.");
    expect(screen.queryByText(/Mara/)).toBeNull();
  });
});

describe("M-04 d45 with A-122 — a demotion to Employee ends a personal session at once: the hook issues no token at the next refresh", () => {
  it("M-04 d45 — a refused token refresh lands on sign-in, not an error-filled shell", async () => {
    const w = await makeWorld();
    const auth = createFakeAuth({ ...w.ownerClaims, store_id: w.storeA });
    renderWith(makeDeps({ wax: w.ownerClient, auth, reader: readerFor(ownerMe(w)) }), <AppShell storeScoped><Screen /></AppShell>);
    await screen.findByText("Store-scoped screen");
    act(() => auth.refuseRefresh());
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("E-01 d37 — an enrolment session can create a passkey and nothing else (A-117)", () => {
  it("E-01 d37 — no route but the passkey step renders under an enrolment session", async () => {
    const w = await makeWorld();
    renderWith(makeDeps({ wax: w.ownerClient, auth: createFakeAuth(claims({ principal: "enrolment", user_id: w.owner, sub: "x" })), reader: readerFor(ownerMe(w)) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByText(/Finish creating your passkey/)).toBeTruthy();
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
  });
});

describe("E-01 d24 — with no session the shell sends the browser to sign-in", () => {
  it("E-01 d24 — no claims: nothing renders and the route is the sign-in page", async () => {
    const w = await makeWorld();
    renderWith(makeDeps({ wax: w.ownerClient, auth: createFakeAuth(null) }), <AppShell storeScoped><Screen /></AppShell>);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("E-01 d27 — a personal session has no lapse, so every state it can reach offers a sign-out (d41's forced step included)", () => {
  it("E-01 d41 — the forced step offers Sign out, which ends the session and returns to sign-in", async () => {
    const w = await makeWorld();
    const auth = createFakeAuth({ ...w.ownerClaims, store_id: w.storeA });
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), auth, reader: readerFor(ownerMe(w, { initials: null }), false) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByRole("heading", { name: "Set your initials and PIN" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(auth.methods()).toContain("signOut"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
  });

  it("E-01 d27 — the could-not-be-loaded state offers Sign out", async () => {
    const w = await makeWorld();
    const auth = createFakeAuth({ ...w.ownerClaims, store_id: w.storeA });
    const user = userEvent.setup();
    renderWith(makeDeps({ wax: w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), auth, reader: readerFor(null) }), (
      <AppShell storeScoped><Screen /></AppShell>
    ));
    expect(await screen.findByText("This session could not be loaded. Sign in again.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(auth.methods()).toContain("signOut"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
  });
});
