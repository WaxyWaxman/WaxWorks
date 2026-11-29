import { describe, expect, it } from "vitest";
import { failureOf } from "./supabase-port";
import { claimsFromAccessToken } from "./claims";

describe("A-122 — the hook issues no token to an Employee or an inactive person; the screen reads that as no personal session", () => {
  it("A-122 — the hook's role_refused and no_principal both read as no_principal", () => {
    expect(failureOf({ message: "role_refused", status: 403 })).toBe("no_principal");
    expect(failureOf({ message: "no_principal", status: 403 })).toBe("no_principal");
  });

  it("E-01 d24 — a wrong password is refused; a network failure is unreachable; a cancelled passkey prompt is refused", () => {
    expect(failureOf({ message: "Invalid login credentials", status: 400 })).toBe("refused");
    expect(failureOf({ message: "Failed to fetch", status: 0, name: "AuthRetryableFetchError" })).toBe("unreachable");
    expect(failureOf({ message: "The operation either timed out or was not allowed.", name: "WebAuthnError" })).toBe("refused");
  });
});

describe("A-87 — a session carries its principal and scope as claims", () => {
  it("A-87 — claims decode from an access token's payload", () => {
    const payload = btoa(JSON.stringify({ sub: "a", principal: "store", org_id: "o", store_id: "s" })).replace(/=+$/, "");
    expect(claimsFromAccessToken(`x.${payload}.y`)).toEqual({ principal: "store", org_id: "o", store_id: "s", user_id: null, sub: "a", session_id: null });
    expect(claimsFromAccessToken("garbage").principal).toBeNull();
  });
});
