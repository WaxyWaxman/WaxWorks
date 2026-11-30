import { describe, expect, it } from "vitest";
import { acceptUrl } from "./accept-url";

const headers = (h: Record<string, string>) => ({ get: (name: string) => h[name] ?? null });

describe("E-01 d35 with A-116 — every emailed link lands on the accept page of the product's own origin: the redirectTo handed to Auth", () => {
  it("E-01 d35 — the request's origin plus /auth/confirm", () => {
    expect(acceptUrl(headers({ origin: "https://shop.waxworks.test" }))).toBe("https://shop.waxworks.test/auth/confirm");
  });

  it("E-01 d35 — with no Origin header, the forwarded protocol and the host", () => {
    expect(acceptUrl(headers({ "x-forwarded-proto": "http", host: "127.0.0.1:3000" }))).toBe("http://127.0.0.1:3000/auth/confirm");
  });

  it("A-116 — with no origin and no host there is no URL to send: it throws rather than send https:///auth/confirm", () => {
    expect(() => acceptUrl(headers({}))).toThrow(/origin/);
  });
});
