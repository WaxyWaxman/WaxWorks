import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createFakeClient } from "@waxworks/contracts/fake";
import { makeDeps, renderWith, stubReader } from "@/test-support/deps";
import { claims, createFakeAuth } from "@/test-support/fake-auth";
import { testActions } from "@/test-support/actions";
import { recording } from "@/test-support/world";
import { AppShell } from "@/components/shell/app-shell";
import { PersonalSignIn } from "@/components/auth/personal-sign-in";
import { ADMIN, HOME } from "@/lib/routes";
import type { Claims } from "@/lib/auth/claims";
import { AdminShell } from "./admin-shell";
import { CreateOrganization } from "./create-organization";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => router.replace.mockClear());

const SYS = "00000000-0000-4000-8000-0000000000aa";
const sysClaims = claims({ principal: "sysadmin", sub: SYS, session_id: "sys-session" });
const sysFake = () => createFakeClient({
  session: { principal: "sysadmin", org_id: null, store_id: null, user_id: null, terminal_id: null, auth_uid: SYS },
  sysadmins: [{ auth_user_id: SYS, name: "Sys Admin" }],
});

function openAdmin(c: Claims | null, fake = sysFake()) {
  const rec = recording(fake);
  const actions = testActions(rec.client, fake);
  const auth = createFakeAuth(c);
  renderWith(makeDeps({ wax: rec.client, auth, reader: stubReader() }), (
    <AdminShell><CreateOrganization action={actions.organizations.create} /></AdminShell>
  ));
  return { user: userEvent.setup(), actions, fake, rec, auth };
}

async function fillOrg(user: ReturnType<typeof userEvent.setup>, f: { name: string; owner: string; email: string }) {
  if (f.name) await user.type(screen.getByLabelText("Organization name"), f.name);
  if (f.owner) await user.type(screen.getByLabelText("First Owner's name"), f.owner);
  if (f.email) await user.type(screen.getByLabelText("First Owner's email"), f.email);
}

describe("S-01 d1 with A-90 — a System Administrator reaches identity data only; the sysadmin principal and its route group", () => {
  it.each([
    ["store", claims({ principal: "store", org_id: "o", store_id: "s", sub: "x" })],
    ["person", claims({ principal: "person", org_id: "o", user_id: "u", sub: "x" })],
    ["enrolment", claims({ principal: "enrolment", user_id: "u", sub: "x" })],
  ])("S-01 d1 — a %s principal sees nothing of (admin)", async (_k, c) => {
    const { rec } = openAdmin(c);
    expect(await screen.findByText("This area is for WaxWorks System Administrators.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Create Organization" })).toBeNull();
    expect(screen.queryByLabelText("Organization name")).toBeNull();
    expect(rec.calls).toEqual([]);
  });

  it("S-01 d1 — a sysadmin sees Create Organization, and nothing a Store sells, holds or owes", async () => {
    openAdmin(sysClaims);
    expect(await screen.findByRole("heading", { name: "Create Organization" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\$|sales|sold|on hand|owed|takings|balance/i);
  });

  it("S-01 d1 — no session goes to sign-in", async () => {
    openAdmin(null);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByRole("heading", { name: "Create Organization" })).toBeNull();
  });
});

describe("S-01 d4 with S-01 d13 — a System Administrator signs in with a passkey; their session lands in (admin), not the Store pick", () => {
  it("S-01 d4 — a sysadmin session after the passkey sign-in renders (admin): the shell sends it there", async () => {
    const auth = createFakeAuth(null);
    auth.next.signInWithPasskey = sysClaims;
    const user = userEvent.setup();
    const view = renderWith(makeDeps({ wax: sysFake(), auth, reader: stubReader() }), <PersonalSignIn />);
    await user.click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(HOME));
    view.unmount();
    renderWith(makeDeps({ wax: sysFake(), auth, reader: stubReader() }), <AppShell storeScoped><p>Store-scoped screen</p></AppShell>);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(ADMIN));
    expect(screen.queryByText("Store-scoped screen")).toBeNull();
  });
});

describe("S-01 d2 with S-01 d5 and A-91 — Create Organization: three fields; organization_create, then the invite, then auth_user_link (S-01-T2)", () => {
  it("S-01 d5 — the form's three fields and nothing else — not initials, not A-154's contact fields", async () => {
    openAdmin(sysClaims);
    await screen.findByRole("heading", { name: "Create Organization" });
    expect(screen.getAllByRole("textbox").map((t) => (t as HTMLInputElement).labels?.[0]?.textContent)).toEqual(["Organization name", "First Owner's name", "First Owner's email"]);
    expect(screen.queryByLabelText(/initials|phone|contact/i)).toBeNull();
  });

  it("S-01 d2 — the Organization and its invited Owner, with no Store; the actor is the System Administrator's Auth user", async () => {
    const { user, actions, fake, rec } = openAdmin(sysClaims);
    await screen.findByRole("heading", { name: "Create Organization" });
    await fillOrg(user, { name: "Spin City", owner: "Pat Owner", email: "pat@wx.test" });
    await user.click(screen.getByRole("button", { name: "Create Organization" }));
    expect(await screen.findByText("Created Spin City. Pat Owner was sent an invite.")).toBeTruthy();
    expect(rec.calls.find((c) => c.fn === "organization_create")!.args.p_actor_user_id).toBe(SYS);
    expect(actions.auth.calls).toEqual([{ method: "invite", args: ["pat@wx.test"] }]);
    expect(fake.inspect().users[0]).toEqual(expect.objectContaining({ display_name: "Pat Owner", role: "owner", store_ids: [], initials: null }));
  });

  it("S-01 d2 — a refused function makes no Auth call: a deactivated System Administrator is refused in words", async () => {
    const fake = createFakeClient({
      session: { principal: "sysadmin", org_id: null, store_id: null, user_id: null, terminal_id: null, auth_uid: SYS },
      sysadmins: [{ auth_user_id: SYS, name: "Sys Admin", active: false }],
    });
    const { user, actions } = openAdmin(sysClaims, fake);
    await screen.findByRole("heading", { name: "Create Organization" });
    await fillOrg(user, { name: "Spin City", owner: "Pat Owner", email: "pat@wx.test" });
    await user.click(screen.getByRole("button", { name: "Create Organization" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Only an active System Administrator can create an Organization.");
    expect(actions.auth.calls).toEqual([]);
  });

  it("S-01 d2 — email_required and invalid_input (p_name, p_owner_name) are answered in words", async () => {
    const { user, actions } = openAdmin(sysClaims);
    await screen.findByRole("heading", { name: "Create Organization" });
    expect(screen.getByRole("button", { name: "Create Organization" })).toHaveProperty("disabled", true);
    await fillOrg(user, { name: "Spin City", owner: "Pat Owner", email: "not-an-email" });
    await user.click(screen.getByRole("button", { name: "Create Organization" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Check the fields: the Organization's name, the first Owner's name and a valid email are needed.");
    expect(actions.auth.calls).toEqual([]);
  });

  it("A-91 — the invite fails after the commit: the screen says the Organization exists and the email did not go", async () => {
    const { user, actions } = openAdmin(sysClaims);
    actions.auth.failing.invite = "smtp_unavailable";
    await screen.findByRole("heading", { name: "Create Organization" });
    await fillOrg(user, { name: "Spin City", owner: "Pat Owner", email: "pat@wx.test" });
    await user.click(screen.getByRole("button", { name: "Create Organization" }));
    expect(await screen.findByText("Created Spin City, but the invite to Pat Owner did not go.")).toBeTruthy();
    expect(actions.log.events).toEqual([{ act: "organization_create", step: "auth", error_class: "smtp_unavailable" }]);
  });

  it("A-91 — Auth already holds the address: said without calling a person an account (lexicon, User)", async () => {
    const { user, actions } = openAdmin(sysClaims);
    actions.auth.hold("pat@wx.test", "elsewhere", "confirmed");
    await screen.findByRole("heading", { name: "Create Organization" });
    await fillOrg(user, { name: "Spin City", owner: "Pat Owner", email: "pat@wx.test" });
    await user.click(screen.getByRole("button", { name: "Create Organization" }));
    const status = await screen.findByRole("status");
    expect(status.textContent).toBe("Created Spin City, but that email cannot be used for an invite: it is already in use.");
    expect(status.textContent).not.toMatch(/account/);
  });

  it("A-91 not all-or-nothing — the action rejecting: could not confirm, do not try again, and the form clears (finding 46)", async () => {
    const fake = sysFake();
    const rec = recording(fake);
    renderWith(makeDeps({ wax: rec.client, auth: createFakeAuth(sysClaims), reader: stubReader() }), (
      <AdminShell><CreateOrganization action={async () => { throw new Error("500"); }} /></AdminShell>
    ));
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Create Organization" });
    await fillOrg(user, { name: "Spin City", owner: "Pat Owner", email: "pat@wx.test" });
    await user.click(screen.getByRole("button", { name: "Create Organization" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not confirm. Do not try again: ask a project owner to check whether the Organization was created.");
    expect(screen.queryByDisplayValue("Spin City")).toBeNull();
    expect(screen.queryByDisplayValue("Pat Owner")).toBeNull();
    expect(screen.queryByDisplayValue("pat@wx.test")).toBeNull();
  });
});
