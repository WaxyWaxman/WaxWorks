import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { store_create, user_add, user_assign, user_change_role, user_deactivate, user_set_pin, type UserAddInput } from "@waxworks/contracts";
import type { FakeClient } from "@waxworks/contracts/fake";
import { fakeReader, makeDeps, renderWith } from "@/test-support/deps";
import { makeWorld, personal, personSession, recording, type World } from "@/test-support/world";
import { testActions } from "@/test-support/actions";
import { ShellContext, type ShellValue } from "@/components/shell/shell-context";
import { ManagerLine } from "@/components/pin/manager-line";
import type { Actor } from "@/lib/session/actor";
import { UsersArea, type PeopleActions } from "./users-area";

const jo = (w: World): Actor => ({ user_id: w.people.JD, display_name: "Jo Doe", role: "employee", initials: "JD" });

function storeShell(w: World): ShellValue {
  const a = jo(w);
  return { kind: "store", storeId: w.storeA, terminalId: w.terminalA, terminalName: "Till 1", staff: a, identify: async () => a, setLapseSuppressed: () => {} };
}

function personShell(holder: Actor, storeId: string): ShellValue {
  return { kind: "person", holder, storeId, identify: async () => holder };
}

const olive = (w: World): Actor => ({ user_id: w.owner, display_name: "Olive Owner", role: "owner", initials: null });
const mara = (w: World): Actor => ({ user_id: w.people.MM, display_name: "Mara Manager", role: "manager", initials: null });

interface Opened {
  user: ReturnType<typeof userEvent.setup>;
  actions: ReturnType<typeof testActions>;
  client: FakeClient;
}

function open(w: World, client: FakeClient, shell: ShellValue, tamper?: (a: PeopleActions) => PeopleActions): Opened {
  const actions = testActions(client, w.fake);
  const people = tamper ? tamper(actions.people) : actions.people;
  renderWith(makeDeps({ wax: client, reader: fakeReader(client) }), (
    <ShellContext.Provider value={shell}>
      <ManagerLine area="User administration"><UsersArea actions={people} /></ManagerLine>
    </ShellContext.Provider>
  ));
  return { user: userEvent.setup(), actions, client };
}

const asOwner = (w: World) => open(w, w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), personShell(olive(w), w.storeA));
const asManager = (w: World) => open(w, w.fake.withSession(personSession(w.org_id, w.people.MM, w.storeA)), personShell(mara(w), w.storeA));
const atTill = (w: World, tamper?: (a: PeopleActions) => PeopleActions) => open(w, w.storeClient, storeShell(w), tamper);

async function press(user: Opened["user"], digits: string) {
  for (const d of digits) await user.click(screen.getByRole("button", { name: d }));
}

const row = async (name: string) => screen.findByRole("region", { name });
const addForm = () => screen.getByRole("form", { name: "Add a person" });

async function fillAdd(user: Opened["user"], f: { name: string; initials?: string; role?: "Employee" | "Manager" | "Owner"; stores?: string[]; email?: string; pin?: string }) {
  const form = addForm();
  await user.type(within(form).getByLabelText("Name"), f.name);
  if (f.initials !== undefined) await user.type(within(form).getByLabelText("Initials"), f.initials);
  if (f.role) await user.click(within(form).getByRole("radio", { name: f.role }));
  for (const s of f.stores ?? []) await user.click(within(form).getByRole("checkbox", { name: s }));
  if (f.email) await user.type(within(form).getByLabelText(/^Email/), f.email);
  if (f.pin !== undefined) await user.type(within(form).getByLabelText("PIN"), f.pin);
}

const people = (w: World) => w.fake.inspect().users;

const SERVICE = { principal: "service" as const, org_id: null, store_id: null, user_id: null, terminal_id: null };
/** The write-back (A-114), as an accepted invite leaves a person: linked to an Auth user; `enrol` adds the passkey (A-117). */
async function link(w: World, user_id: string, enrol = false) {
  const service = w.fake.withSession(SERVICE);
  const id = `00000000-0000-4000-8000-${user_id.replace(/-/g, "").slice(0, 12)}`;
  await service.rpc("auth_user_link", { p_kind: "user", p_row_id: user_id, p_auth_user_id: id, p_request_id: crypto.randomUUID() });
  if (enrol) await service.rpc("auth_user_link", { p_kind: "passkey", p_row_id: user_id, p_auth_user_id: id, p_request_id: crypto.randomUUID() });
  return id;
}
const h = (w: World) => ({ ...personal(w.owner), p_manager_pin: null });

describe("A-55 with M-04 d24 as amended by M-04 d31 — authorising user administration: by PIN on a store session, by the session itself on a personal session; the screen is authorised as a whole, once (M-04-T14)", () => {
  it("M-04 d31 — store session: nothing renders before a PIN; one PIN, then Add and Deactivate without re-asking", async () => {
    const w = await makeWorld();
    const rec = recording(w.storeClient);
    const actions = testActions(rec.client, w.fake);
    renderWith(makeDeps({ wax: rec.client, reader: fakeReader(w.storeClient) }), (
      <ShellContext.Provider value={storeShell(w)}>
        <ManagerLine area="User administration"><UsersArea actions={actions.people} /></ManagerLine>
      </ShellContext.Provider>
    ));
    const user = userEvent.setup();
    expect(screen.queryByRole("heading", { name: "Users" })).toBeNull();
    expect(screen.queryByRole("form", { name: "Add a person" })).toBeNull();
    await press(user, "1234");
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN", stores: [] });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    await screen.findByText("Added Nia New.");
    // A second act inside the area: Deactivate, on a row the till shows. (Assign
    // cannot be the second act at a till: it shows only its Store's people and
    // names only its Store, so no one shown has a Store left to be assigned.)
    const yo = await row("Yara");
    await user.click(within(yo).getByRole("button", { name: "Deactivate" }));
    await user.click(within(yo).getByRole("button", { name: "Confirm deactivation" }));
    await within(await row("Yara")).findByText("Yara is deactivated.");
    // A-89: every manager-only write re-sends the crossing PIN; the pad is not shown again.
    expect(rec.calls.filter((c) => c.fn === "manager_authorize_pin")).toHaveLength(1);
    expect(screen.queryByLabelText(/PIN, \d of 4 digits/)).toBeNull();
    expect(rec.calls.find((c) => c.fn === "user_add")!.args.p_manager_pin).toBe("1234");
    expect(rec.calls.find((c) => c.fn === "user_deactivate")!.args.p_manager_pin).toBe("1234");
  });

  it("M-04 d31 — personal session: no pad; the area renders at once", async () => {
    const w = await makeWorld();
    asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    expect(screen.queryByLabelText(/PIN, \d of 4 digits/)).toBeNull();
    expect(screen.queryByRole("button", { name: "1" })).toBeNull();
  });
});

describe("M-04 d31 — the name every log row carries is the person who crossed, resolved from the PIN or from the session and never from a constant", () => {
  it("M-04 d31 — store session: the users.log row names the PIN's holder as authoriser and the staff session's Employee as actor", async () => {
    const w = await makeWorld();
    const { user } = atTill(w);
    await press(user, "1234");
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN" });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    await screen.findByText("Added Nia New.");
    const nia = people(w).find((u) => u.display_name === "Nia New")!;
    const added = w.fake.inspect().log.find((l) => l.subject_id === nia.user_id && l.action === "user_added")!;
    expect(added).toEqual(expect.objectContaining({ manager_user_id: w.people.MM, actor_user_id: w.people.JD, principal: "store", terminal_id: w.terminalA }));
  });

  it("M-04 d31 — personal session: the row names the session holder", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN", stores: ["Hot Wax"] });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    await screen.findByText("Added Nia New.");
    const nia = people(w).find((u) => u.display_name === "Nia New")!;
    const added = w.fake.inspect().log.find((l) => l.subject_id === nia.user_id && l.action === "user_added")!;
    expect(added).toEqual(expect.objectContaining({ manager_user_id: w.owner, actor_user_id: w.owner, principal: "person" }));
  });
});

describe("M-04 d30 — what a Manager may do to Users; the write path refuses what the screen should not have offered (M-04-T12)", () => {
  it("M-04 d30 — a Manager's Add offers the Employee role only; an Owner sees all three", async () => {
    const w = await makeWorld();
    asManager(w);
    await screen.findByRole("heading", { name: "Users" });
    expect(within(addForm()).queryByRole("radio", { name: "Manager" })).toBeNull();
    expect(within(addForm()).queryByRole("radio", { name: "Owner" })).toBeNull();
    expect(within(addForm()).getByText("Employee")).toBeTruthy();
  });

  it("M-04 d30 — an Owner on a personal session is offered Employee, Manager and Owner", async () => {
    const w = await makeWorld();
    asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    for (const r of ["Employee", "Manager", "Owner"]) expect(within(addForm()).getByRole("radio", { name: r })).toBeTruthy();
  });

  it("M-04 d30 — a crafted Manager-role Add from a Manager is refused by the fake, and the refusal is shown, not swallowed", async () => {
    const w = await makeWorld();
    const { user } = open(w, w.fake.withSession(personSession(w.org_id, w.people.MM, w.storeA)), personShell(mara(w), w.storeA),
      (a) => ({ ...a, add: (i: UserAddInput) => a.add({ ...i, p_role: "manager", p_email: "x@wx.test", p_pin: "2468" }) }));
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN", stores: ["Hot Wax"] });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    expect(await within(addForm()).findByRole("alert")).toHaveProperty("textContent", "Only an Owner can do that.");
    expect(people(w).some((u) => u.display_name === "Nia New")).toBe(false);
  });

  it("M-04 d30 — a Manager sees no act on an Owner's row", async () => {
    const w = await makeWorld();
    asManager(w);
    const oo = await row("Olive Owner");
    for (const b of ["Deactivate", "Set PIN", "Send reset", "Re-send invite", "Assign"]) expect(within(oo).queryByRole("button", { name: b })).toBeNull();
  });
});

describe("M-04 d37 — a Manager may deactivate an Employee who shares any one of their Stores; assignment is unchanged — only at their own Stores (M-04-T18)", () => {
  it("M-04 d37 — a Manager at Hot Wax deactivates an Employee at Hot Wax and Cold Wax; Assign and Unassign offer only the Manager's own Stores", async () => {
    const w = await makeWorld();
    const { store_id: storeC } = await store_create(w.ownerClient, { ...h(w), p_trading_name: "Third Wax", p_store_account_email: "c@wx.test" });
    await user_assign(w.ownerClient, { ...h(w), p_user_id: w.people.MM, p_store_id: storeC });
    await user_assign(w.ownerClient, { ...h(w), p_user_id: w.people.JD, p_store_id: w.storeB });
    const { user } = asManager(w);
    const jd = await row("Jo Doe");
    const assign = within(jd).getByRole("combobox", { name: "Assign to a Store" });
    expect(within(assign).getAllByRole("option").map((o) => o.textContent)).toEqual(["Third Wax"]);
    expect(within(jd).getByRole("button", { name: "Unassign from Hot Wax" })).toBeTruthy();
    expect(within(jd).queryByRole("button", { name: /Unassign from (Cold Wax|another Store)/ })).toBeNull();
    await user.click(within(jd).getByRole("button", { name: "Deactivate" }));
    await user.click(within(jd).getByRole("button", { name: "Confirm deactivation" }));
    await waitFor(() => expect(people(w).find((u) => u.user_id === w.people.JD)!.active).toBe(false));
  });
});

describe("M-04 d13 with M-04 d20 and E-01 d25 — initials are unique within a Store and Add enforces it; trimmed and upper-cased when written (M-04-T1)", () => {
  it("M-04 d20 — ` zq ` is shown back as `ZQ`", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Zed Quill", initials: " zq ", stores: ["Hot Wax"] });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    expect(within(await row("Zed Quill")).getByText("ZQ")).toBeTruthy();
  });

  it("M-04 d13 — a clash reads held by <name>, from the refusal's detail", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Jade Dune", initials: "jd", stores: ["Hot Wax"] });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    expect((await within(addForm()).findByRole("alert")).textContent).toBe("Those initials are held at that Store by Jo Doe.");
  });
});

describe("M-04 d27 — Owners may hold no assignment; an Employee or a Manager must hold at least one", () => {
  it("M-04 d27 — an Employee with no Store cannot be submitted; an Owner with none can", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN" });
    const add = within(addForm()).getByRole("button", { name: "Add" });
    expect(add).toHaveProperty("disabled", true);
    await user.click(within(addForm()).getByRole("radio", { name: "Owner" }));
    await user.type(within(addForm()).getByLabelText(/^Email/), "nia@wx.test");
    expect(add).toHaveProperty("disabled", false);
    await user.click(add);
    await screen.findByText(/Added Nia New\./);
    expect(people(w).find((u) => u.display_name === "Nia New")).toEqual(expect.objectContaining({ role: "owner", store_ids: [] }));
  });

  it("M-04 d27 — invalid_state / no_store, when it arrives, is answered in words", async () => {
    const w = await makeWorld();
    const { user } = open(w, w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), personShell(olive(w), w.storeA),
      (a) => ({ ...a, add: (i: UserAddInput) => a.add({ ...i, p_store_ids: [] }) }));
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN", stores: ["Hot Wax"] });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    expect((await within(addForm()).findByRole("alert")).textContent).toBe("An Employee or a Manager needs at least one Store.");
  });
});

describe("M-04 d29 as amended by M-04 d38, with M-04 d36 — an Employee's email is optional; a Manager or Owner is invited (M-04-T13, T17)", () => {
  it("M-04 d36 — an Employee is added with no email and no invite", async () => {
    const w = await makeWorld();
    const { user, actions } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN", stores: ["Hot Wax"] });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    await screen.findByText("Added Nia New.");
    expect(actions.auth.calls).toEqual([]);
  });

  it("M-04 d29 — a Manager added from the screen: the invite goes, and the screen says so", async () => {
    const w = await makeWorld();
    const { user, actions } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Max Mode", initials: "MX", role: "Manager", stores: ["Hot Wax"], email: "max@wx.test", pin: "5555" });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    await screen.findByText("Added Max Mode. An invite was sent.");
    expect(actions.auth.methods()).toEqual(["invite"]);
  });

  it("M-04 d29 — email_required is answered in words", async () => {
    const w = await makeWorld();
    const { user } = open(w, w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), personShell(olive(w), w.storeA),
      (a) => ({ ...a, add: (i: UserAddInput) => a.add({ ...i, p_email: null }) }));
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Max Mode", initials: "MX", role: "Manager", stores: ["Hot Wax"], email: "max@wx.test", pin: "5555" });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    expect((await within(addForm()).findByRole("alert")).textContent).toBe("A Manager or an Owner needs an email address: the invite goes there.");
  });
});

describe("M-04 d35 — every Manager and Owner who holds a Store holds a PIN: Add refuses without one (M-04-T16)", () => {
  it("M-04 d35 — the PIN field appears for a Manager, and for an Owner with a Store, and is required", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    const form = addForm();
    expect(within(form).queryByLabelText("PIN")).toBeNull();
    await user.click(within(form).getByRole("radio", { name: "Owner" }));
    expect(within(form).queryByLabelText("PIN")).toBeNull();
    await user.click(within(form).getByRole("checkbox", { name: "Hot Wax" }));
    expect(within(form).getByLabelText("PIN")).toBeTruthy();
    await user.click(within(form).getByRole("radio", { name: "Manager" }));
    await user.type(within(form).getByLabelText("Name"), "Max Mode");
    await user.type(within(form).getByLabelText("Initials"), "MX");
    await user.type(within(form).getByLabelText(/^Email/), "max@wx.test");
    expect(within(form).getByRole("button", { name: "Add" })).toHaveProperty("disabled", true);
    await user.type(within(form).getByLabelText("PIN"), "5555");
    expect(within(form).getByRole("button", { name: "Add" })).toHaveProperty("disabled", false);
  });
});

describe("M-04 d58 with M-04 d51 — adding a Manager or an Owner is refused at the till, role_refused / person; at the till, Add creates Employees only", () => {
  it("M-04 d58 — store session: no Manager or Owner choice", async () => {
    const w = await makeWorld();
    const { user } = atTill(w);
    await press(user, "9999");
    await screen.findByRole("heading", { name: "Users" });
    expect(within(addForm()).queryByRole("radio", { name: "Manager" })).toBeNull();
    expect(within(addForm()).queryByRole("radio", { name: "Owner" })).toBeNull();
  });

  it("M-04 d58 — the person refusal sends the user to a phone or laptop, not a role message", async () => {
    const w = await makeWorld();
    const { user } = atTill(w, (a) => ({ ...a, add: (i: UserAddInput) => a.add({ ...i, p_role: "manager", p_email: "x@wx.test" }) }));
    await press(user, "9999");
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN" });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    expect((await within(addForm()).findByRole("alert")).textContent).toBe("That needs a personal session: sign in as yourself on a phone or laptop.");
  });
});

describe("M-04 d28 as amended by M-04 d32 — a four-digit PIN, never a value; a PIN clash is refused with in use at this Store and no name (M-04-T15)", () => {
  it("M-04 d28 — a three- or five-digit entry is not submitted; the field is masked", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Max Mode", initials: "MX", role: "Manager", stores: ["Hot Wax"], email: "max@wx.test", pin: "555" });
    const pin = within(addForm()).getByLabelText("PIN");
    expect(pin).toHaveProperty("type", "password");
    const add = within(addForm()).getByRole("button", { name: "Add" });
    expect(add).toHaveProperty("disabled", true);
    await user.type(pin, "55");
    expect(add).toHaveProperty("disabled", true);
  });

  it("M-04 d32 — after a clash the text names no person and the PIN field is cleared", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Max Mode", initials: "MX", role: "Manager", stores: ["Hot Wax"], email: "max@wx.test", pin: "9999" });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    const alert = await within(addForm()).findByRole("alert");
    expect(alert.textContent).toBe("That PIN is in use at this Store.");
    expect(alert.textContent).not.toMatch(/Olive|Owner|Mara/);
    expect(within(addForm()).getByLabelText("PIN")).toHaveProperty("value", "");
  });
});

describe("M-04 d39 with M-04 d28 — Employees have no PIN", () => {
  it("M-04 d28 — no PIN field for the Employee role; no Set PIN control on an Employee's row", async () => {
    const w = await makeWorld();
    asOwner(w);
    await screen.findByRole("heading", { name: "Users" });
    expect(within(addForm()).queryByLabelText("PIN")).toBeNull();
    expect(within(await row("Jo Doe")).queryByRole("button", { name: "Set PIN" })).toBeNull();
  });
});

describe("M-04 d15 as corrected by M-04 d18, with M-04 d5 — deactivation removes access at the write path; users are deactivated, never deleted (M-04-T8)", () => {
  it("M-04 d5 — confirm, call; the row reads deactivated and stays listed; no delete control anywhere", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    const ry = await row("Remy Delacroix");
    await user.click(within(ry).getByRole("button", { name: "Deactivate" }));
    expect(people(w).find((u) => u.user_id === w.people.RD)!.active).toBe(true);
    await user.click(within(ry).getByRole("button", { name: "Confirm deactivation" }));
    await waitFor(() => expect(within(screen.getByRole("region", { name: "Remy Delacroix" })).getByText("Deactivated")).toBeTruthy());
    expect(people(w).find((u) => u.user_id === w.people.RD)!.active).toBe(false);
    expect(screen.queryByRole("button", { name: /delete|remove/i })).toBeNull();
  });
});

describe("M-04 d26 — at least one active Owner, always (owner_floor)", () => {
  it("M-04 d26 — deactivating the last active Owner is answered in words that name the fix", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    const oo = await row("Olive Owner");
    await user.click(within(oo).getByRole("button", { name: "Deactivate" }));
    await user.click(within(oo).getByRole("button", { name: "Confirm deactivation" }));
    expect((await within(oo).findByRole("alert")).textContent).toBe("Olive Owner is the only active Owner. Make someone else an Owner first.");
  });
});

describe("M-04 d54 with M-04 d48 — the screen greys out every act that cannot apply to a deactivated person (M-04-T27)", () => {
  it("M-04 d54 — Deactivate, Set PIN, Send reset and Re-send invite are disabled on a deactivated row", async () => {
    const w = await makeWorld();
    await user_deactivate(w.ownerClient, { ...h(w), p_user_id: w.people.MM });
    asOwner(w);
    const mm = await row("Mara Manager");
    for (const b of ["Deactivate", "Set PIN", "Send reset", "Re-send invite"]) expect(within(mm).getByRole("button", { name: b })).toHaveProperty("disabled", true);
  });

  it("M-04 d54 — a stale screen's submit is answered with the inactive refusal in words", async () => {
    const w = await makeWorld();
    await link(w, w.people.MM);
    const { user } = asOwner(w);
    const mm = await row("Mara Manager");
    await user_deactivate(w.ownerClient, { ...h(w), p_user_id: w.people.MM });
    await user.click(within(mm).getByRole("button", { name: "Send reset" }));
    expect((await within(mm).findByRole("alert")).textContent).toBe("Mara Manager is deactivated. Reactivate them first.");
  });
});

describe("M-04 d16 and M-04 Requirements — wherever initials are shown for audit, the display resolves to the User's name", () => {
  it("M-04 d16 — two people who held JD at different times are told apart by name", async () => {
    const w = await makeWorld();
    await user_deactivate(w.ownerClient, { ...h(w), p_user_id: w.people.JD });
    await user_add(w.ownerClient, { ...h(w), p_display_name: "Jade Dune", p_initials: "JD", p_role: "employee", p_email: null, p_store_ids: [w.storeA], p_pin: null });
    asOwner(w);
    const old = await row("Jo Doe");
    const now = await row("Jade Dune");
    expect(within(old).getByText("JD")).toBeTruthy();
    expect(within(old).getByText("Deactivated")).toBeTruthy();
    expect(within(now).getByText("JD")).toBeTruthy();
  });
});

describe("M-04 d27 as amended by M-04 d32, with M-04 d34 and M-04 d35 — Assign and Unassign refusals, each in words (M-04-T11)", () => {
  it("M-04 d27 — an initials clash at Assign names its holder", async () => {
    const w = await makeWorld();
    await user_add(w.ownerClient, { ...h(w), p_display_name: "Jen Dale", p_initials: "JD", p_role: "employee", p_email: null, p_store_ids: [w.storeB], p_pin: null });
    const { user } = asOwner(w);
    const jen = await row("Jen Dale");
    await user.selectOptions(within(jen).getByRole("combobox", { name: "Assign to a Store" }), "Hot Wax");
    await user.click(within(jen).getByRole("button", { name: "Assign" }));
    expect((await within(jen).findByRole("alert")).textContent).toBe("Those initials are held at that Store by Jo Doe.");
  });

  it("M-04 d32 — a PIN clash at Assign names nobody, and its log row survives the refusal", async () => {
    const w = await makeWorld();
    await user_add(w.ownerClient, { ...h(w), p_display_name: "Max Mode", p_initials: "MX", p_role: "manager", p_email: "max@wx.test", p_store_ids: [w.storeB], p_pin: "1234" });
    const { user } = asOwner(w);
    const max = await row("Max Mode");
    await user.selectOptions(within(max).getByRole("combobox", { name: "Assign to a Store" }), "Hot Wax");
    await user.click(within(max).getByRole("button", { name: "Assign" }));
    const alert = await within(max).findByRole("alert");
    expect(alert.textContent).toBe("Their PIN is in use at that Store. Set them a different PIN first.");
    expect(alert.textContent).not.toMatch(/Mara/);
    expect(w.fake.inspect().log.some((l) => l.action === "pin_clash_refused")).toBe(true);
  });

  it("M-04 d27 — Unassign of an Employee's last Store is answered in words", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    const bb = await row("Bea Bright");
    await user.click(within(bb).getByRole("button", { name: "Unassign from Cold Wax" }));
    expect((await within(bb).findByRole("alert")).textContent).toBe("That is their last Store. An Employee or a Manager keeps at least one.");
  });

  it("M-04 d34 — an Owner with no initials: Assign says to set them first", async () => {
    const w = await makeWorld();
    await user_add(w.ownerClient, { ...h(w), p_display_name: "Ola Second", p_initials: null, p_role: "owner", p_email: "ola@wx.test", p_store_ids: [], p_pin: null });
    const { user } = asOwner(w);
    const ola = await row("Ola Second");
    await user.selectOptions(within(ola).getByRole("combobox", { name: "Assign to a Store" }), "Hot Wax");
    await user.click(within(ola).getByRole("button", { name: "Assign" }));
    expect((await within(ola).findByRole("alert")).textContent).toBe("They have no initials yet: initials come before a Store.");
  });

  it("M-04 d35 — an Owner's first assignment without a PIN is refused pin_required, answered in words", async () => {
    const w = await makeWorld();
    await user_add(w.ownerClient, { ...h(w), p_display_name: "Ola Second", p_initials: "OS", p_role: "owner", p_email: "ola@wx.test", p_store_ids: [], p_pin: null });
    const { user } = asOwner(w);
    const ola = await row("Ola Second");
    await user.selectOptions(within(ola).getByRole("combobox", { name: "Assign to a Store" }), "Hot Wax");
    await user.click(within(ola).getByRole("button", { name: "Assign" }));
    expect((await within(ola).findByRole("alert")).textContent).toBe("They need a PIN before they hold a Store. Set their PIN first.");
  });
});

describe("M-04 d50, which supersedes M-04 d41 for an Owner's PIN — a Manager sets the PIN only of a Manager who shares one of their Stores (M-04-T24, T29)", () => {
  it("M-04 d50 — a Manager sees no Set PIN on an Owner's row or on a Manager at another Store; their own row has it", async () => {
    const w = await makeWorld();
    await user_add(w.ownerClient, { ...h(w), p_display_name: "Max Mode", p_initials: "MX", p_role: "manager", p_email: "max@wx.test", p_store_ids: [w.storeB], p_pin: "5555" });
    asManager(w);
    expect(within(await row("Olive Owner")).queryByRole("button", { name: "Set PIN" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Max Mode" })).toBeNull();
    expect(within(await row("Mara Manager")).getByRole("button", { name: "Set PIN" })).toBeTruthy();
  });

  it("M-04 d50 — an Owner sees Set PIN on every Manager's and Owner's row, their own included", async () => {
    const w = await makeWorld();
    await user_add(w.ownerClient, { ...h(w), p_display_name: "Max Mode", p_initials: "MX", p_role: "manager", p_email: "max@wx.test", p_store_ids: [w.storeB], p_pin: "5555" });
    asOwner(w);
    for (const n of ["Olive Owner", "Mara Manager", "Max Mode"]) expect(within(await row(n)).getByRole("button", { name: "Set PIN" })).toBeTruthy();
  });
});

describe("M-04 d51 — every act that sets a PIN runs on a personal session only, never at the till (M-04-T29)", () => {
  it("M-04 d51 — store session: no Set PIN control on any row", async () => {
    const w = await makeWorld();
    const { user } = atTill(w);
    await press(user, "9999");
    await row("Mara Manager");
    expect(screen.queryByRole("button", { name: "Set PIN" })).toBeNull();
  });
});

describe("M-04 d62 — Set PIN refuses, pin_required, a PIN equal to the one held when a Manager last set it; the screen says a different PIN", () => {
  it("M-04 d62 — an Owner re-setting a Manager-set PIN to the same digits reads choose a different PIN", async () => {
    const w = await makeWorld();
    const { user_id: max } = await user_add(w.ownerClient, { ...h(w), p_display_name: "Max Mode", p_initials: "MX", p_role: "manager", p_email: "max@wx.test", p_store_ids: [w.storeA], p_pin: "5555" });
    const mm = w.fake.withSession(personSession(w.org_id, w.people.MM, w.storeA));
    await user_set_pin(mm, { ...personal(w.people.MM), p_manager_pin: null, p_user_id: max, p_pin: "6666" });
    const { user } = asOwner(w);
    const r = await row("Max Mode");
    await user.click(within(r).getByRole("button", { name: "Set PIN" }));
    await user.type(within(r).getByLabelText("New PIN"), "6666");
    await user.click(within(r).getByRole("button", { name: "Save PIN" }));
    expect((await within(r).findByRole("alert")).textContent).toBe("Choose a different PIN.");
    expect(within(r).getByLabelText("New PIN")).toHaveProperty("value", "");
  });
});

describe("M-04 d56 — Clearing a PIN; settled 2026-11-29 by sr-talbot: no Clear control, Set PIN changes a PIN and never clears one", () => {
  it("M-04 d56 — no Clear control on any row; an empty PIN cannot be submitted", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    const mm = await row("Mara Manager");
    expect(screen.queryByRole("button", { name: /clear/i })).toBeNull();
    await user.click(within(mm).getByRole("button", { name: "Set PIN" }));
    expect(within(mm).queryByRole("button", { name: /clear/i })).toBeNull();
    expect(within(mm).getByRole("button", { name: "Save PIN" })).toHaveProperty("disabled", true);
  });
});

describe("A-119 with A-121 — a refusal the record must keep is returned, not raised: the screen reads a returned pin_clash exactly as a raised one", () => {
  it("A-119 — Set PIN's clash reads as Add's (row 10's text), the field is cleared, and the refused attempt's log row commits", async () => {
    const w = await makeWorld();
    const { user } = asOwner(w);
    const mm = await row("Mara Manager");
    await user.click(within(mm).getByRole("button", { name: "Set PIN" }));
    await user.type(within(mm).getByLabelText("New PIN"), "9999");
    await user.click(within(mm).getByRole("button", { name: "Save PIN" }));
    expect((await within(mm).findByRole("alert")).textContent).toBe("That PIN is in use at this Store.");
    expect(within(mm).getByLabelText("New PIN")).toHaveProperty("value", "");
    expect(w.fake.inspect().log.filter((l) => l.subject_id === w.people.MM && l.action === "pin_clash_refused")).toHaveLength(1);
  });
});

describe("A-140 with A-89 — an authoriser who no longer qualifies after the function's last lock is refused role_refused", () => {
  it("A-140 — the crosser is demoted between two acts: the second shows the refusal and the area asks to cross again", async () => {
    const w = await makeWorld();
    const { user_id: second } = await user_add(w.ownerClient, { ...h(w), p_display_name: "Ola Second", p_initials: null, p_role: "owner", p_email: "ola@wx.test", p_store_ids: [], p_pin: null });
    await link(w, w.people.MM);
    const { user, actions } = atTill(w);
    await press(user, "9999");
    const mm = await row("Mara Manager");
    await user.click(within(mm).getByRole("button", { name: "Send reset" }));
    await within(mm).findByText("A re-enrolment link was sent.");
    const ola = w.fake.withSession(personSession(w.org_id, second, null));
    await user_change_role(ola, { ...personal(second), p_manager_pin: null, p_user_id: w.owner, p_role: "manager", p_email: null, p_pin: null });
    await user.click(within(screen.getByRole("region", { name: "Mara Manager" })).getByRole("button", { name: "Send reset" }));
    expect(await screen.findByText("Only an Owner can do that. Cross the manager-only line again.")).toBeTruthy();
    expect(screen.getByLabelText(/PIN, 0 of 4 digits/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Users" })).toBeNull();
    expect(actions.auth.methods()).toEqual(["sendRecovery"]);
  });
});

describe("A-114 with M-04 d38 — Send reset on a Manager's or Owner's row, Owner only", () => {
  it("A-114 — the button is absent for a Manager crosser and on an Employee's row", async () => {
    const w = await makeWorld();
    asManager(w);
    expect(within(await row("Mara Manager")).queryByRole("button", { name: "Send reset" })).toBeNull();
    expect(within(await row("Jo Doe")).queryByRole("button", { name: "Send reset" })).toBeNull();
  });

  it("A-114 — an Owner's Send reset sends the link and says so; never on an Employee's row", async () => {
    const w = await makeWorld();
    await link(w, w.people.MM);
    const { user, actions } = asOwner(w);
    expect(within(await row("Jo Doe")).queryByRole("button", { name: "Send reset" })).toBeNull();
    const mm = await row("Mara Manager");
    await user.click(within(mm).getByRole("button", { name: "Send reset" }));
    await within(mm).findByText("A re-enrolment link was sent.");
    expect(actions.auth.calls).toEqual([{ method: "sendRecovery", args: ["mm@wx.test"] }]);
  });

  it("A-114 with finding 15 — on a row with no Auth user yet, Send reset sends nothing and says so: Auth would answer success for an address it does not hold", async () => {
    const w = await makeWorld();
    const { user, actions } = asOwner(w);
    const mm = await row("Mara Manager");
    await user.click(within(mm).getByRole("button", { name: "Send reset" }));
    expect((await within(mm).findByRole("status")).textContent).toBe("No invite has gone to Mara Manager yet, so there is nothing to reset. Use Re-send invite.");
    expect(actions.auth.calls).toEqual([]);
    expect(w.fake.inspect().log.some((l) => l.subject_id === w.people.MM && l.action === "reset_link_sent")).toBe(false);
  });
});

describe("A-114 with M-04 d43 — Re-send invite on the row, Owner only; enrolled answered by pointing at Send reset", () => {
  it("M-04 d43 — someone who has enrolled is offered no Re-send invite", async () => {
    const w = await makeWorld();
    await link(w, w.people.MM, true);
    asOwner(w);
    const mm = await row("Mara Manager");
    expect(within(mm).queryByRole("button", { name: "Re-send invite" })).toBeNull();
    expect(within(mm).getByRole("button", { name: "Send reset" })).toBeTruthy();
  });

  it("A-114 — on a stale screen, the enrolled refusal's text points at Send reset", async () => {
    const w = await makeWorld();
    const { user, actions } = asOwner(w);
    const mm = await row("Mara Manager");
    await link(w, w.people.MM, true); // enrolled after the list was read
    await user.click(within(mm).getByRole("button", { name: "Re-send invite" }));
    expect((await within(mm).findByRole("alert")).textContent).toBe("Mara Manager has already enrolled a passkey. Use Send reset instead.");
    expect(actions.auth.calls).toEqual([]);
  });

  it("A-114 (sr-talbot's interim, 2026-11-29) — Auth already holds the address: the row says it cannot be used, and nothing else is sent", async () => {
    const w = await makeWorld();
    const { user, actions } = asOwner(w);
    actions.auth.hold("mm@wx.test", "elsewhere", "confirmed");
    const mm = await row("Mara Manager");
    await user.click(within(mm).getByRole("button", { name: "Re-send invite" }));
    expect((await within(mm).findByRole("alert")).textContent).toBe("That email address cannot be used for an invite.");
    expect(actions.auth.methods()).toEqual(["invite"]);
  });

  it("A-114 with M-04 d43 — on a linked row whose invite was accepted but no passkey enrolled, Auth's unusable answer points at Send reset", async () => {
    const w = await makeWorld();
    const id = await link(w, w.people.MM);
    const { user, actions } = asOwner(w);
    actions.auth.hold("mm@wx.test", id, "confirmed"); // accepted the invite: the email is confirmed
    const mm = await row("Mara Manager");
    await user.click(within(mm).getByRole("button", { name: "Re-send invite" }));
    expect((await within(mm).findByRole("alert")).textContent).toBe("Mara Manager has already accepted an invite, so another cannot be sent. Use Send reset instead.");
    expect(actions.auth.methods()).toEqual(["invite"]);
  });
});

describe("M-04 d65 — on a store session, the Users area lists the people assigned to that Store", () => {
  it("M-04 d65 — at Hot Wax's till, Bea Bright (Cold Wax only) is not listed; Hot Wax's people are", async () => {
    const w = await makeWorld();
    const { user } = atTill(w);
    await press(user, "9999");
    await row("Jo Doe");
    expect(screen.queryByRole("region", { name: "Bea Bright" })).toBeNull();
  });
});

describe("M-04 d51 with M-04 d32 — at the till, Assign's PIN clash does not advise Set PIN, which the till does not offer", () => {
  // Read from the wording module directly: Assign has no row to act on at a till
  // (it shows only its Store's people and names only its Store), so a stale
  // screen or a later change is the only way the clash could arrive there.
  it("M-04 d51 — the clash text on a store session points at a personal session", async () => {
    const { wording } = await import("@/components/refusals/wording");
    const text = wording("assign", { key: "pin_clash", detail: null }, "Max Mode", "store");
    expect(text).toBe("Their PIN is in use at that Store. A different PIN is set on a personal session: sign in as yourself on a phone or laptop.");
    expect(text).not.toMatch(/Set them/);
    expect(wording("assign", { key: "pin_clash", detail: null }, "Max Mode", "person")).toBe("Their PIN is in use at that Store. Set them a different PIN first.");
  });

  it("M-04 d51 — Assign's pin_required on a store session points at a personal session, not Set PIN (finding 47)", async () => {
    const { wording } = await import("@/components/refusals/wording");
    const text = wording("assign", { key: "pin_required", detail: null }, "Max Mode", "store");
    expect(text).toBe("They need a PIN before they hold a Store. A PIN is set on a personal session: sign in as yourself on a phone or laptop.");
    expect(text).not.toMatch(/Set their PIN/);
    expect(wording("assign", { key: "pin_required", detail: null }, "Max Mode", "person")).toBe("They need a PIN before they hold a Store. Set their PIN first.");
  });
});

describe("A-91 not all-or-nothing — a Server Action call that rejects (network, a 500) is never silent: the screen cannot know whether it committed", () => {
  it("A-91 — Add committed but its answer was lost: the screen says so and reads the list again, where the person shows", async () => {
    const w = await makeWorld();
    const { user } = open(w, w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), personShell(olive(w), w.storeA), (a) => ({
      ...a,
      add: async (i) => {
        await a.add(i);
        throw new Error("the response was lost");
      },
    }));
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Nia New", initials: "NN", stores: ["Hot Wax"] });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    expect((await within(addForm()).findByRole("alert")).textContent).toBe("Could not confirm — check the list before trying again.");
    expect(await row("Nia New")).toBeTruthy();
  });

  it("A-91 — a row's Send reset rejecting says the same", async () => {
    const w = await makeWorld();
    await link(w, w.people.MM);
    const { user } = open(w, w.fake.withSession(personSession(w.org_id, w.owner, w.storeA)), personShell(olive(w), w.storeA), (a) => ({
      ...a,
      sendReset: async () => {
        throw new Error("500");
      },
    }));
    const mm = await row("Mara Manager");
    await user.click(within(mm).getByRole("button", { name: "Send reset" }));
    expect((await within(await row("Mara Manager")).findByRole("alert")).textContent).toBe("Could not confirm — check the list before trying again.");
  });
});

describe("A-91 — a function that commits and an Auth call that fails leaves a users row with no Auth user behind it, which is visible and re-sendable", () => {
  it("A-91 — the invite fails: the person is listed, the message says the email did not go, Re-send is offered and works", async () => {
    const w = await makeWorld();
    const { user, actions } = asOwner(w);
    actions.auth.failing.invite = "smtp_unavailable";
    await screen.findByRole("heading", { name: "Users" });
    await fillAdd(user, { name: "Max Mode", initials: "MX", role: "Manager", stores: ["Hot Wax"], email: "max@wx.test", pin: "5555" });
    await user.click(within(addForm()).getByRole("button", { name: "Add" }));
    await screen.findByText("Max Mode was added, but the invite email did not go.");
    expect(await row("Max Mode")).toBeTruthy();
    delete actions.auth.failing.invite;
    await user.click(screen.getByRole("button", { name: "Re-send invite to Max Mode" }));
    await screen.findByText("The invite was sent again.");
    expect(actions.log.events).toEqual([{ act: "user_add", step: "auth", error_class: "smtp_unavailable" }]);
    expect(JSON.stringify(actions.log.events)).not.toMatch(/max@wx\.test|5555/);
  });
});
