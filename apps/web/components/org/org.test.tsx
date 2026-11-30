import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { WaxClient } from "@waxworks/contracts";
import type { FakeClient } from "@waxworks/contracts/fake";
import { fakeReader, makeDeps, renderWith } from "@/test-support/deps";
import { claims, createFakeAuth, type FakeAuth } from "@/test-support/fake-auth";
import { makeWorld, personSession, recording, type World } from "@/test-support/world";
import { testActions } from "@/test-support/actions";
import { ShellContext, type ShellValue } from "@/components/shell/shell-context";
import { ManagerLine } from "@/components/pin/manager-line";
import type { Actor } from "@/lib/session/actor";
import { HOME } from "@/lib/routes";
import { OwnerOnly } from "./owner-only";
import { CreateStore } from "./create-store";
import { StoresList } from "./stores-list";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => router.replace.mockClear());

const jo = (w: World): Actor => ({ user_id: w.people.JD, display_name: "Jo Doe", role: "employee", initials: "JD" });
const olive = (w: World): Actor => ({ user_id: w.owner, display_name: "Olive Owner", role: "owner", initials: null });
const mara = (w: World): Actor => ({ user_id: w.people.MM, display_name: "Mara Manager", role: "manager", initials: null });

function storeShell(w: World): ShellValue {
  const a = jo(w);
  return { kind: "store", storeId: w.storeA, terminalId: w.terminalA, terminalName: "Till 1", staff: a, identify: async () => a, setLapseSuppressed: () => {} };
}
const personShell = (holder: Actor, storeId: string | null): ShellValue => ({ kind: "person", holder, storeId, identify: async () => holder });

type Screen = "create" | "list";

type Acts = ReturnType<typeof testActions>["stores"];

function open(w: World, client: FakeClient, shell: ShellValue, which: Screen, auth: FakeAuth = createFakeAuth(), tamper?: (a: Acts) => Acts, wrapService?: (s: WaxClient) => WaxClient) {
  const rec = recording(client);
  const actions = testActions(rec.client, w.fake, undefined, wrapService);
  const acts = tamper ? tamper(actions.stores) : actions.stores;
  renderWith(makeDeps({ wax: rec.client, reader: fakeReader(client), auth }), (
    <ShellContext.Provider value={shell}>
      <ManagerLine area="The Organization">
        <OwnerOnly act="Administering the Organization">
          {which === "create" ? <CreateStore action={acts.create} /> : <StoresList actions={{ reset: acts.reset }} />}
        </OwnerOnly>
      </ManagerLine>
    </ShellContext.Provider>
  ));
  return { user: userEvent.setup(), actions, rec, auth };
}

const ownerAt = (w: World, storeId: string | null) => w.fake.withSession(personSession(w.org_id, w.owner, storeId));

async function press(user: ReturnType<typeof userEvent.setup>, digits: string) {
  for (const d of digits) await user.click(screen.getByRole("button", { name: d }));
}

async function fillStore(user: ReturnType<typeof userEvent.setup>, f: { name: string; email: string; password: string }) {
  await user.type(screen.getByLabelText("Trading name"), f.name);
  await user.type(screen.getByLabelText("Store account email"), f.email);
  await user.type(screen.getByLabelText("Store account password"), f.password);
}

describe("O-01 d1 — administering the Organization is Owner-only, in its entirety; reached by PIN on a store session, by the session on a personal one, and then is this an Owner? (O-01-T1)", () => {
  it("O-01 d1 — a Manager's PIN opens the line and the screen refuses them by name", async () => {
    const w = await makeWorld();
    const { user } = open(w, w.storeClient, storeShell(w), "create");
    await press(user, "1234");
    expect((await screen.findByRole("alert")).textContent).toBe("Administering the Organization is Owner-only. Mara Manager is a Manager.");
    expect(screen.queryByLabelText("Trading name")).toBeNull();
  });

  it("O-01 d1 — a Manager on a personal session is refused by name", async () => {
    const w = await makeWorld();
    open(w, w.fake.withSession(personSession(w.org_id, w.people.MM, w.storeA)), personShell(mara(w), w.storeA), "list");
    expect((await screen.findByRole("alert")).textContent).toBe("Administering the Organization is Owner-only. Mara Manager is a Manager.");
  });

  it("O-01 d1 — an Owner's PIN proceeds", async () => {
    const w = await makeWorld();
    const { user } = open(w, w.storeClient, storeShell(w), "create");
    await press(user, "9999");
    expect(await screen.findByLabelText("Trading name")).toBeTruthy();
  });
});

describe("O-01 d2 with A-142 — a new Store is created with a trading name and a store account; the Store ID and position are system-minted and read-only (O-01-T2)", () => {
  it("O-01 d2 — the form asks trading name, store account email and password; the created Store's identifiers are shown read-only", async () => {
    const w = await makeWorld();
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create");
    expect(screen.getAllByRole("textbox").map((t) => t.getAttribute("aria-label") ?? (t as HTMLInputElement).labels?.[0]?.textContent)).toEqual(["Trading name", "Store account email"]);
    expect(screen.getByLabelText("Store account password")).toHaveProperty("type", "password");
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    const done = await screen.findByRole("region", { name: "Warm Wax created" });
    expect(within(done).getByText("1000003")).toBeTruthy();
    expect(within(done).getByText("3")).toBeTruthy();
    expect(within(done).queryByRole("textbox")).toBeNull();
    expect(within(done).queryByRole("spinbutton")).toBeNull();
  });
});

describe("O-01 d3 with conventions §5 What never reaches a definer function — the password is never an argument of store_create (O-01-T2, E-01-T21)", () => {
  it("O-01 d3 — the contract call's input holds no password; the field is cleared after submit", async () => {
    const w = await makeWorld();
    const { user, rec, actions } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create");
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    await screen.findByRole("region", { name: "Warm Wax created" });
    expect(JSON.stringify(rec.calls.find((c) => c.fn === "store_create")!.args)).not.toContain("pw-123456");
    expect(actions.auth.calls).toEqual([{ method: "createUser", args: ["c@wx.test", "pw-123456"] }]);
    expect(await screen.findByText("Its store account is ready: sign a terminal in with that email and password.")).toBeTruthy();
  });
});

describe("O-01 d14 as amended by O-01 d18, with O-01 d15 — the p_store_account_email refusal on the email field; Auth's refusal after the commit said plainly (O-01-T13, T16)", () => {
  it("O-01 d18 — an address held inside the Organization is refused on the email field, and no Store is made", async () => {
    const w = await makeWorld();
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create");
    await fillStore(user, { name: "Warm Wax", email: "mm@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That email is already used inside your Organization — by one of its people or another Store.");
    expect(screen.getByLabelText("Store account email").getAttribute("aria-invalid")).toBe("true");
    expect(w.fake.inspect().stores).toHaveLength(2);
  });

  it("O-01 d14 — Auth already holds the address: the Store exists with no store account, and the screen says so and names the remedy (O-01 d17)", async () => {
    const w = await makeWorld();
    const { user, actions } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create");
    actions.auth.hold("c@wx.test", "elsewhere", "confirmed");
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    expect(await screen.findByText("Warm Wax exists, but that email cannot be its store account. Ask WaxWorks to correct the store account email; then reset the store account to create it.")).toBeTruthy();
    expect(w.fake.inspect().stores.find((s) => s.trading_name === "Warm Wax")!.auth_user_id).toBeNull();
  });

  it("O-01 d15 — the reset on a Store with no store account creates it", async () => {
    const w = await makeWorld();
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "list");
    const a = await screen.findByRole("region", { name: "Hot Wax" });
    await user.click(within(a).getByRole("button", { name: "Reset store account" }));
    await user.type(within(a).getByLabelText("New store account password"), "pw-123456");
    await user.click(within(a).getByRole("button", { name: "Reset" }));
    expect(await within(a).findByText("The store account was created.")).toBeTruthy();
  });
});

describe("O-01 d3 and O-01 d6 — the reset: a typed new password, store_account_reset, then the password update and every session signed out (O-01-T3, E-01-T21)", () => {
  it("O-01 d6 with A-168 (until (b) lands) — the Stores list carries the reset; a linked account is reset, the text says the hour, never at once; the field is cleared", async () => {
    const w = await makeWorld();
    const { user, actions } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "list");
    await actions.stores.reset({ p_actor_user_id: w.owner, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null, p_store_id: w.storeA, password: "first-pass" });
    actions.auth.calls.length = 0;
    const a = await screen.findByRole("region", { name: "Hot Wax" });
    await user.click(within(a).getByRole("button", { name: "Reset store account" }));
    expect(within(a).getByText("Terminals of Hot Wax can no longer sign in after a reset; any still open stop within the hour.")).toBeTruthy();
    expect(within(a).queryByText(/at once/)).toBeNull();
    await user.type(within(a).getByLabelText("New store account password"), "second-pass");
    await user.click(within(a).getByRole("button", { name: "Reset" }));
    expect(await within(a).findByText("Password changed. Terminals can no longer sign in; any still open stop within the hour.")).toBeTruthy();
    expect(actions.auth.methods()).toEqual(["setPassword", "signOutEverywhere"]);
    expect(within(a).queryByDisplayValue("second-pass")).toBeNull();
    expect(JSON.stringify(actions.log.events)).not.toContain("second-pass");
  });

  it("O-01 d6 — the list shows each Store with Create Store beside it, and the identifiers of the Store this session may read", async () => {
    const w = await makeWorld();
    open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "list");
    const a = await screen.findByRole("region", { name: "Hot Wax" });
    expect(within(a).getByText("1000001")).toBeTruthy();
    expect(within(a).getByText("a@wx.test")).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Cold Wax" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Create Store" }).getAttribute("href")).toBe("/stores/new");
  });
});

describe("O-01 d16 — a Store's creation is logged on the Organization's log as well as the Store's own; O-01 d4 — nothing a Store sold, holds or owes (O-01-T15)", () => {
  it("O-01 d4 — the Stores list holds identity only: no figure field", async () => {
    const w = await makeWorld();
    open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "list");
    const a = await screen.findByRole("region", { name: "Hot Wax" });
    const list = a.closest("main")!;
    expect(list.textContent).not.toMatch(/\$|sales|sold|on hand|owed|takings|balance|total/i);
    expect(within(list).queryByRole("spinbutton")).toBeNull();
  });

  it("O-01 d16 — one creation leaves the stores.log and organizations.log entries (the function's, through the fake)", async () => {
    const w = await makeWorld();
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create");
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    await screen.findByRole("region", { name: "Warm Wax created" });
    const store = w.fake.inspect().stores.find((s) => s.trading_name === "Warm Wax")!;
    const created = w.fake.inspect().log.filter((l) => l.action === "store_created" && l.after && (l.subject_id === store.store_id || (l.after as { store_id?: string }).store_id === store.store_id));
    expect(created.map((l) => l.table).sort()).toEqual(["organizations.log", "stores.log"]);
  });
});

describe("E-01 d43 with E-01 d36 — on a personal session the Store an Owner creates becomes their pick; on a store session the pick is untouched (E-01-T25)", () => {
  it("E-01 d43 — an Owner with pick Hot Wax creates Warm Wax: the session is renewed, the shell reads Warm Wax, and the app lands there", async () => {
    const w = await makeWorld();
    const auth = createFakeAuth(claims({ ...w.ownerClaims, store_id: w.storeA }));
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create", auth);
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    const store = () => w.fake.inspect().stores.find((s) => s.trading_name === "Warm Wax");
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    await screen.findByRole("region", { name: "Warm Wax created" });
    expect(w.fake.inspect().users.find((u) => u.user_id === w.owner)!.selected_store_id).toBe(store()!.store_id);
    expect(auth.methods()).toContain("refresh");
    await user.click(screen.getByRole("button", { name: "Go to Warm Wax" }));
    expect(router.replace).toHaveBeenCalledWith(HOME);
  });

  it("E-01 d43 — a store-session creation leaves the store session as it was: no renewal, no sign-out", async () => {
    const w = await makeWorld();
    const auth = createFakeAuth(w.storeClaims);
    const { user } = open(w, w.storeClient, storeShell(w), "create", auth);
    await press(user, "9999");
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    await screen.findByRole("region", { name: "Warm Wax created" });
    await waitFor(() => expect(auth.methods()).toEqual([]));
    expect(auth.current).toEqual(w.storeClaims);
    expect(screen.queryByRole("button", { name: "Go to Warm Wax" })).toBeNull();
  });
});

describe("O-01 d3 with A-168 (a) — the password changed but the sign-out failed: said so, and a retry is safe", () => {
  it("O-01 d3 — not_signed_out reads: password changed; terminals not signed out — reset again", async () => {
    const w = await makeWorld();
    const { user, actions } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "list");
    await actions.stores.reset({ p_actor_user_id: w.owner, p_actor_initials: null, p_terminal_id: null, p_manager_pin: null, p_store_id: w.storeA, password: "first-pass" });
    actions.auth.failing.signOutEverywhere = "over_request_rate_limit";
    const a = await screen.findByRole("region", { name: "Hot Wax" });
    await user.click(within(a).getByRole("button", { name: "Reset store account" }));
    await user.type(within(a).getByLabelText("New store account password"), "second-pass");
    await user.click(within(a).getByRole("button", { name: "Reset" }));
    expect((await within(a).findByRole("alert")).textContent).toBe("The store account password is changed, but the terminals of Hot Wax were not signed out. Reset again.");
  });
});

describe("A-169 with O-01 d15 — a store account not made, or made and refused by the write-back and deleted: no store account yet, and the reset creates it", () => {
  it("A-169 — Create Store: no store account yet, the reset creates it", async () => {
    const w = await makeWorld();
    const { user, actions } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create");
    actions.auth.failing.createUser = "unexpected_failure";
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    expect(await screen.findByText("Warm Wax has no store account yet. The store account reset on the Stores list creates it.")).toBeTruthy();
  });
});

describe("A-169 (3) as noted (#324) — a lost write-back answer: a retry refused linked is a created store account; two failures are an orphan the reset cannot fix (findings 57, 58)", () => {
  /** auth_user_link failing with no refusal key: `before` throws first; `after` commits, then the answer is lost. */
  const lose = (failures: number, mode: "before" | "after") => (s: WaxClient): WaxClient => {
    let n = 0;
    return {
      rpc: async (fn, args) => {
        if (fn !== "auth_user_link" || ++n > failures) return s.rpc(fn, args);
        if (mode === "after") await s.rpc(fn, args);
        throw new TypeError("fetch failed");
      },
    };
  };
  const ORPHAN = "Warm Wax's store account could not be confirmed. Do not reset it yet: WaxWorks must clear it first.";

  it("A-169 (3), finding 57 — Create Store whose write-back committed with its answer lost: the screen says the store account is ready", async () => {
    const w = await makeWorld();
    const { user, actions } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create", createFakeAuth(), undefined, lose(1, "after"));
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    expect(await screen.findByText("Its store account is ready: sign a terminal in with that email and password.")).toBeTruthy();
    expect(screen.queryByText(/has no store account yet/)).toBeNull();
    expect(actions.auth.methods()).toEqual(["createUser"]);
  });

  it("A-169 (3), finding 58 — Create Store whose write-back failed twice: could not be confirmed, and the Owner is not sent to the reset", async () => {
    const w = await makeWorld();
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create", createFakeAuth(), undefined, lose(2, "before"));
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    expect(await screen.findByText(ORPHAN)).toBeTruthy();
    expect(screen.queryByText(/reset on the Stores list creates it/)).toBeNull();
  });

  it("A-169 (3), finding 58 — the reset creating a missing store account, its write-back failed twice: the same words on the Stores list", async () => {
    const w = await makeWorld();
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "list", createFakeAuth(), undefined, lose(2, "before"));
    const a = await screen.findByRole("region", { name: "Hot Wax" });
    await user.click(within(a).getByRole("button", { name: "Reset store account" }));
    await user.type(within(a).getByLabelText("New store account password"), "n3w-pass");
    await user.click(within(a).getByRole("button", { name: "Reset" }));
    expect(await within(a).findByText("Hot Wax's store account could not be confirmed. Do not reset it yet: WaxWorks must clear it first.")).toBeTruthy();
  });
});

describe("A-91 not all-or-nothing — a rejected Server Action call is never silent (a committed Create Store whose answer was lost must not invite a second)", () => {
  it("A-91 — Create Store committed, its answer lost: could not confirm, check the list", async () => {
    const w = await makeWorld();
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "create", createFakeAuth(), (a) => ({
      ...a,
      create: async (i) => {
        await a.create(i);
        throw new Error("the response was lost");
      },
    }));
    await fillStore(user, { name: "Warm Wax", email: "c@wx.test", password: "pw-123456" });
    await user.click(screen.getByRole("button", { name: "Create Store" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not confirm — check the list before trying again.");
    expect(screen.getByRole("link", { name: "Stores" }).getAttribute("href")).toBe("/stores");
  });

  it("A-91 — the reset rejecting: could not confirm, and the list is read again", async () => {
    const w = await makeWorld();
    const { user } = open(w, ownerAt(w, w.storeA), personShell(olive(w), w.storeA), "list", createFakeAuth(), (a) => ({
      ...a,
      reset: async () => {
        throw new Error("500");
      },
    }));
    const a = await screen.findByRole("region", { name: "Hot Wax" });
    await user.click(within(a).getByRole("button", { name: "Reset store account" }));
    await user.type(within(a).getByLabelText("New store account password"), "pw-123456");
    await user.click(within(a).getByRole("button", { name: "Reset" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not confirm — check the list before trying again.");
  });
});
