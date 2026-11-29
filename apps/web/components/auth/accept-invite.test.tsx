import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createFakeClient } from "@waxworks/contracts/fake";
import { makeDeps, renderWith } from "@/test-support/deps";
import { claims, createFakeAuth } from "@/test-support/fake-auth";
import type { EnrolmentResult } from "@/lib/enrolment/confirm";
import type { Claims } from "@/lib/auth/claims";
import { AcceptInvite } from "./accept-invite";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const enrolling = claims({ principal: "enrolment", user_id: "u-1", sub: "auth-1" });
const signedIn = claims({ principal: "person", org_id: "o", user_id: "u-1", sub: "auth-1" });
/** Another person's personal session — an Owner's, opened in another tab of the same browser profile (A-166). */
const owner = claims({ principal: "person", org_id: "o", user_id: "u-x", sub: "auth-x" });

const SWAPPED_BEFORE = "This browser is no longer signed in to your invitation — someone signed in here in another tab or window. No passkey was created. Ask the person who added you to send the link again.";
const REMOVED = "Your passkey could not be saved to your account and has been removed. Ask the person who added you to send the link again.";
const ORPHANED = "Your passkey may have been saved to another person's account. Do not use it — tell the person who added you.";
const WRONG_ACCOUNT = "That passkey belongs to a different account. Sign in with the passkey you just created.";

beforeEach(() => router.replace.mockClear());

function page(options: { tokenHash?: string | null; verify?: "ok" | "refused" | "no_principal"; verified?: Claims; confirm?: (expectedSub: string) => Promise<EnrolmentResult> } = {}) {
  const auth = createFakeAuth();
  if (options.verify && options.verify !== "ok") auth.answers.verifyLink = { ok: false, reason: options.verify };
  auth.next.verifyLink = options.verified ?? enrolling;
  auth.next.signInWithPasskey = signedIn;
  const confirm = vi.fn<(expectedSub: string) => Promise<EnrolmentResult>>(options.confirm ?? (async () => ({ ok: true })));
  const wax = createFakeClient();
  const rpc = vi.spyOn(wax, "rpc");
  renderWith(makeDeps({ wax, auth }), <AcceptInvite tokenHash={options.tokenHash === undefined ? "hash-1" : options.tokenHash} type="invite" confirm={confirm} />);
  return { auth, confirm, rpc, user: userEvent.setup() };
}

describe("E-01 d35 — the link lands on a Wax Works page, the person creates a passkey, and they are signed in (A-116: the product's own origin)", () => {
  it("E-01 d35 — a valid link's token_hash is verified on this page and renders the passkey step", async () => {
    const { auth } = page();
    expect(await screen.findByRole("heading", { name: "Create your passkey" })).toBeTruthy();
    expect(auth.calls[0]).toEqual({ method: "verifyLink", args: ["hash-1", "invite"] });
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });
});

describe("E-01 d35 — a link that has expired or been used opens a page that says so and tells them to ask for it again", () => {
  it("E-01 d35 — an expired or used token renders the dead-link page and calls nothing", async () => {
    const { auth, confirm, rpc } = page({ verify: "refused" });
    expect(await screen.findByRole("heading", { name: "This link has expired or been used" })).toBeTruthy();
    expect(screen.getByText(/Ask the person who added you to send it again/)).toBeTruthy();
    expect(auth.methods()).toEqual(["verifyLink"]);
    expect(confirm).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("E-01 d35 — a page opened with no token at all is the same dead-link page", async () => {
    const { auth } = page({ tokenHash: null });
    expect(await screen.findByRole("heading", { name: "This link has expired or been used" })).toBeTruthy();
    expect(auth.calls).toHaveLength(0);
  });
});

describe("A-131 — an enrolment session exists only inside an issued link's window", () => {
  it("A-131 — a token the hook refuses (window closed) renders the dead-link page, not an error", async () => {
    const { auth, confirm } = page({ verify: "no_principal" });
    expect(await screen.findByRole("heading", { name: "This link has expired or been used" })).toBeTruthy();
    expect(screen.queryByText(/error/i)).toBeNull();
    expect(auth.methods()).toEqual(["verifyLink"]);
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("E-01 d37 — the link's session can create a passkey and nothing else; once the passkey exists the person is signed in with it (A-117)", () => {
  it("E-01 d37 — create, confirm on the server, then a passkey sign-in: two prompts, then a personal session", async () => {
    const { auth, confirm, user } = page();
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "signOut", "signInWithPasskey"]);
    expect(auth.calls.find((c) => c.method === "signOut")!.args).toEqual(["local"]);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith("auth-1");
    expect(auth.current?.principal).toBe("person");
  });

  it("E-01 d37 — a passkey that is not created confirms nothing and signs nobody in", async () => {
    const { auth, confirm, user } = page();
    auth.answers.registerPasskey = { ok: false, reason: "refused" };
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The passkey was not created. Try again.");
    expect(confirm).not.toHaveBeenCalled();
    expect(auth.methods()).not.toContain("signInWithPasskey");
  });

  it("E-01 d37 — a server that finds no passkey (no_passkey) offers to create it again, and only then re-registers", async () => {
    const { auth, confirm, user } = page({ confirm: async () => ({ ok: false, reason: "no_passkey" }) });
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe("No passkey was found for you. Create it again.");
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(auth.methods()).not.toContain("signInWithPasskey");
    expect(router.replace).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Create a passkey" }));
    await waitFor(() => expect(auth.methods().filter((m) => m === "registerPasskey")).toHaveLength(2));
  });
});

describe("A-117 — a write-back can fail after the passkey exists; the page retries the write-back once", () => {
  it("A-117 — a write-back that fails once is retried automatically, without a second passkey, and the person is signed in", async () => {
    const answers: EnrolmentResult[] = [{ ok: false, reason: "unreachable" }, { ok: true }];
    const { auth, confirm, user } = page({ confirm: async () => answers.shift()! });
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "signOut", "signInWithPasskey"]);
  });

  it("A-117 — a write-back that fails twice still signs the person in with the passkey", async () => {
    const answers: EnrolmentResult[] = [{ ok: false, reason: "unreachable" }, { ok: false, reason: "unreachable" }];
    const { auth, confirm, user } = page({ confirm: async () => answers.shift()! });
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "signOut", "signInWithPasskey"]);
    expect(auth.current?.principal).toBe("person");
  });

  it.each(["link_refused", "not_enrolment"] as const)("A-117 — a write-back refused (%s) is not retried, since a retry cannot succeed; the person is signed in", async (reason) => {
    const { auth, confirm, user } = page({ confirm: async () => ({ ok: false, reason }) });
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "signOut", "signInWithPasskey"]);
  });

  it("A-117 — a Server Action call that throws (the network) counts as unreachable: retried once, then the person is signed in", async () => {
    const { auth, confirm, user } = page({ confirm: async () => { throw new Error("fetch failed"); } });
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "signOut", "signInWithPasskey"]);
  });

  it("A-117 — anything else that throws on the passkey step says so on screen and leaves the button usable", async () => {
    const { auth, user } = page();
    auth.registerPasskey = async () => { throw new Error("boom"); };
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Something went wrong creating your passkey. Try again.");
    expect((screen.getByRole("button", { name: "Create a passkey" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("A-166 — the accept page is bound to the Auth user its link opened", () => {
  it.each([
    ["a personal session", claims({ principal: "person", org_id: "o", user_id: "u-1", sub: "auth-1" })],
    ["an enrolment session with no sub", claims({ principal: "enrolment", user_id: "u-1", sub: null })],
  ])("A-166 (1) — a verified link whose session is %s renders the dead-link page and offers nothing", async (_label, verified) => {
    const { auth, confirm } = page({ verified });
    expect(await screen.findByRole("heading", { name: "This link has expired or been used" })).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(auth.methods()).toEqual(["verifyLink"]);
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([
    ["another person's session (a different sub)", owner],
    ["the same Auth user, no longer an enrolment session", claims({ principal: "person", org_id: "o", user_id: "u-1", sub: "auth-1" })],
    ["no session at all", null],
  ])("A-166 (2) — swapped before Create, to %s: nothing is registered, nothing signed out, and the page says so with no button", async (_label, swapped) => {
    const { auth, confirm, user } = page();
    const button = await screen.findByRole("button", { name: "Create a passkey" });
    auth.current = swapped; // another tab signed in (or out) on this browser profile
    await user.click(button);
    expect((await screen.findByRole("alert")).textContent).toBe(SWAPPED_BEFORE);
    expect(auth.methods()).toEqual(["verifyLink"]);
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("A-166 (3) — swapped during Create: the new passkey is deleted through the session now held, by its id; no confirm, no sign-in", async () => {
    const { auth, confirm, user } = page();
    auth.answers.registerPasskey = { ok: true, passkeyId: "pk-on-x" };
    auth.during.registerPasskey = () => { auth.current = owner; };
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe(REMOVED);
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "deletePasskey"]);
    expect(auth.calls.find((c) => c.method === "deletePasskey")!.args).toEqual(["pk-on-x"]);
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
    expect(auth.current).toBe(owner); // the other tab's session is not signed out
  });

  it.each(["refused", "throws"] as const)("A-166 (3) — swapped during Create and the deletion %s: the person is told not to use the passkey; no confirm, no sign-in", async (outcome) => {
    const { auth, confirm, user } = page();
    auth.during.registerPasskey = () => { auth.current = owner; };
    if (outcome === "refused") auth.answers.deletePasskey = { ok: false, reason: "refused" };
    else auth.during.deletePasskey = () => { throw new Error("fetch failed"); };
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toBe(ORPHANED);
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "deletePasskey"]);
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it.each(["not_enrolment", "link_refused"] as const)("A-166 (5) — a %s write-back after both checks passed still goes on to the passkey sign-in", async (reason) => {
    const { auth, confirm, user } = page({ confirm: async () => ({ ok: false, reason }) });
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(confirm).toHaveBeenCalledWith("auth-1");
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "signOut", "signInWithPasskey"]);
  });

  it("A-166 (5) — a passkey sign-in that opens a different account is signed out locally, and the person is sent to sign in with the passkey they just created", async () => {
    const { auth, user } = page();
    auth.next.signInWithPasskey = owner;
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toContain(WRONG_ACCOUNT);
    expect(auth.methods()).toEqual(["verifyLink", "registerPasskey", "signOut", "signInWithPasskey", "signOut"]);
    expect(auth.calls.at(-1)!.args).toEqual(["local"]);
    expect(auth.current).toBeNull();
    expect(screen.getByRole("link", { name: /sign in/i }).getAttribute("href")).toBe("/sign-in/personal");
    expect(screen.queryByRole("button")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe("A-117 — once the passkey exists the person signs in normally (E-01-U-M1 observation 50)", () => {
  it("A-117 — a passkey sign-in that fails after the passkey is saved points at the personal sign-in page and offers no second passkey", async () => {
    const { auth, user } = page();
    auth.answers.signInWithPasskey = { ok: false, reason: "refused" };
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Your passkey is saved, but it did not sign you in.");
    expect(screen.getByRole("link", { name: /sign in/i }).getAttribute("href")).toBe("/sign-in/personal");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("A-117 — a throw after the passkey is saved (from the sign-out or the sign-in) does not say the passkey failed; it points at the personal sign-in page", async () => {
    const { auth, user } = page();
    auth.during.signInWithPasskey = () => { throw new Error("NotAllowedError"); };
    await user.click(await screen.findByRole("button", { name: "Create a passkey" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Your passkey is saved, but it did not sign you in.");
    expect(alert.textContent).not.toContain("Something went wrong creating your passkey");
    expect(screen.getByRole("link", { name: /sign in/i }).getAttribute("href")).toBe("/sign-in/personal");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
