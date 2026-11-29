import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createFakeClient } from "@waxworks/contracts/fake";
import { makeDeps, renderWith } from "@/test-support/deps";
import { claims, createFakeAuth } from "@/test-support/fake-auth";
import type { EnrolmentResult } from "@/lib/enrolment/confirm";
import { AcceptInvite } from "./accept-invite";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const enrolling = claims({ principal: "enrolment", user_id: "u-1", sub: "auth-1" });
const signedIn = claims({ principal: "person", org_id: "o", user_id: "u-1", sub: "auth-1" });

beforeEach(() => router.replace.mockClear());

function page(options: { tokenHash?: string | null; verify?: "ok" | "refused" | "no_principal"; confirm?: () => Promise<EnrolmentResult> } = {}) {
  const auth = createFakeAuth();
  if (options.verify && options.verify !== "ok") auth.answers.verifyLink = { ok: false, reason: options.verify };
  auth.next.verifyLink = enrolling;
  auth.next.signInWithPasskey = signedIn;
  const confirm = vi.fn(options.confirm ?? (async (): Promise<EnrolmentResult> => ({ ok: true })));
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

  it("A-117 — a write-back that fails twice still signs the person in with the passkey; the column stays null", async () => {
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
