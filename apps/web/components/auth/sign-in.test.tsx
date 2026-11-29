import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { makeDeps, renderWith } from "@/test-support/deps";
import { claims, createFakeAuth } from "@/test-support/fake-auth";
import { createFakeClient } from "@waxworks/contracts/fake";
import { StoreSignIn } from "./store-sign-in";
import { PersonalSignIn } from "./personal-sign-in";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const storeClaims = claims({ principal: "store", org_id: "o", store_id: "s", sub: "a" });

beforeEach(() => router.replace.mockClear());

/** Every field a person could be asked to fill, by role and label rather than by element (a password input has no role). */
const fields = () => [
  ...screen.queryAllByRole("textbox"), ...screen.queryAllByRole("spinbutton"), ...screen.queryAllByRole("combobox"),
  ...screen.queryAllByRole("checkbox"), ...screen.queryAllByLabelText(/password/i),
];

function storePage(auth = createFakeAuth()) {
  renderWith(makeDeps({ wax: createFakeClient(), auth }), <StoreSignIn />);
  return { auth, user: userEvent.setup() };
}

async function fill(user: ReturnType<typeof userEvent.setup>, email: string, password: string) {
  await user.type(screen.getByLabelText("Store account email"), email);
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Sign in the store" }));
}

describe("E-01 d24 — a terminal opens a store session by signing in with the Store's store account (A-130: only from a password sign-in)", () => {
  it("E-01 d24 — the page calls the password sign-in only", async () => {
    const auth = createFakeAuth();
    auth.next.signInWithPassword = storeClaims;
    const { user } = storePage(auth);
    await fill(user, "hotwax@wx.test", "correct horse");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(auth.calls).toEqual([{ method: "signInWithPassword", args: ["hotwax@wx.test", "correct horse"] }]);
  });

  it("E-01 d24 — a wrong password is refused with one wording and opens nothing", async () => {
    const auth = createFakeAuth();
    auth.answers.signInWithPassword = { ok: false, reason: "refused" };
    const { user } = storePage(auth);
    await fill(user, "hotwax@wx.test", "wrong");
    expect((await screen.findByRole("alert")).textContent).toBe("That email and password were not accepted.");
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("O-01 d7 — a closed Store's account (the hook issues no token) is refused with the same wording", async () => {
    const auth = createFakeAuth();
    auth.answers.signInWithPassword = { ok: false, reason: "no_principal" };
    const { user } = storePage(auth);
    await fill(user, "closed@wx.test", "pw");
    expect((await screen.findByRole("alert")).textContent).toBe("That email and password were not accepted.");
  });

  it("E-01 d24 — the password field is a password field and nothing else is asked", () => {
    storePage();
    expect((screen.getByLabelText("Password") as HTMLInputElement).type).toBe("password");
    expect(fields()).toEqual([screen.getByLabelText("Store account email"), screen.getByLabelText("Password")]);
  });
});

describe("E-01 d34 — the store account has no second factor", () => {
  it("E-01 d34 — no second-step state is reachable after a correct password", async () => {
    const auth = createFakeAuth();
    auth.next.signInWithPassword = storeClaims;
    const { user } = storePage(auth);
    await fill(user, "hotwax@wx.test", "correct horse");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(screen.queryByLabelText(/code|factor|one-time/i)).toBeNull();
    expect(screen.queryByText(/code|second factor|verify/i)).toBeNull();
    expect(fields()).toEqual([screen.getByLabelText("Store account email"), screen.getByLabelText("Password")]);
  });
});

describe("M-04 d38 — there is no self-service recovery from the sign-in screen", () => {
  it("M-04 d38 — neither sign-in page renders a recovery link", () => {
    const store = renderWith(makeDeps({ wax: createFakeClient() }), <StoreSignIn />);
    expect(screen.queryByRole("link", { name: /forgot|reset|recover|lost/i })).toBeNull();
    expect(screen.queryByText(/forgot|reset your|recover/i)).toBeNull();
    store.unmount();
    renderWith(makeDeps({ wax: createFakeClient() }), <PersonalSignIn />);
    expect(screen.queryByRole("link", { name: /forgot|reset|recover|lost/i })).toBeNull();
    expect(screen.queryByText(/forgot|reset your|recover/i)).toBeNull();
  });
});

describe("E-01 d33 — a Manager or Owner signs in to a personal session with a passkey and no password, and nothing else", () => {
  it("E-01 d33 — the personal sign-in page offers the passkey only: no password, no SMS, no fallback", async () => {
    const auth = createFakeAuth();
    auth.next.signInWithPasskey = claims({ principal: "person", org_id: "o", user_id: "u" });
    renderWith(makeDeps({ wax: createFakeClient(), auth }), <PersonalSignIn />);
    expect(fields()).toHaveLength(0);
    expect(screen.queryByLabelText(/password|phone|code|email/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /sms|text me|email me|code|password/i })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(auth.methods()).toEqual(["signInWithPasskey"]);
  });

  it("E-01 d33 — a refused passkey says so and opens nothing", async () => {
    const auth = createFakeAuth();
    auth.answers.signInWithPasskey = { ok: false, reason: "refused" };
    renderWith(makeDeps({ wax: createFakeClient(), auth }), <PersonalSignIn />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe("That passkey did not sign you in.");
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("E-01 d27 — Employees have no personal session (A-122: the hook issues no token)", () => {
  it("E-01 d27 — the hook's refusal is shown as no personal session, not an error", async () => {
    const auth = createFakeAuth();
    auth.answers.signInWithPasskey = { ok: false, reason: "no_principal" };
    renderWith(makeDeps({ wax: createFakeClient(), auth }), <PersonalSignIn />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign in with a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This account has no personal session. Work from the counter with your initials.");
    expect(router.replace).not.toHaveBeenCalled();
  });
});
