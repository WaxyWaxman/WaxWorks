import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const config = readFileSync(join(root, "supabase/config.toml"), "utf8");

/** config.toml by section — no TOML parser is a dependency here, and the two questions are flat. */
function sections(toml: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let current = "";
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.trim();
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      current = header[1]!;
      out[current] ??= [];
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    (out[current] ??= []).push(line);
  }
  return out;
}

const bySection = sections(config);
const setting = (section: string, key: string) =>
  bySection[section]?.find((l) => l.startsWith(`${key} `) || l.startsWith(`${key}=`));

describe("A-105 — functions live in app, tables in public; app is exposed to PostgREST for rpc", () => {
  it("[api].schemas exposes app, so M1's first wrapper call does not answer PGRST202", () => {
    const schemas = setting("api", "schemas");
    expect(schemas, "[api].schemas").toBeTruthy();
    expect(schemas).toMatch(/"app"/);
  });

  it("public stays exposed — §5's two policy shapes are written for it", () => {
    expect(setting("api", "schemas")).toMatch(/"public"/);
  });
});

describe("A-139 — internal helpers live in a schema the API does not expose", () => {
  it("[api].schemas does not expose app_internal, nor authz (A-124)", () => {
    const schemas = setting("api", "schemas");
    expect(schemas, "[api].schemas").toBeTruthy();
    expect(schemas).not.toMatch(/"app_internal"/);
    expect(schemas).not.toMatch(/"authz"/);
  });
});

describe("A-91 (amended 2026-09-21) — public sign-up is off in every environment", () => {
  it("no section of config.toml leaves a sign-up path open but the email provider's switch", () => {
    // A-91's four Auth-identity paths are the whole set; a fifth built into every
    // Supabase branch from this file is the finding. Invites via the admin API
    // still work with sign-up off. [auth.email] is the one exception, and it is
    // not a sign-up path (A-91, amended 2026-10-31; the next test).
    const open = Object.entries(bySection)
      .flatMap(([name, lines]) => lines.filter((l) => /^enable_signup\s*=\s*true/.test(l)).map(() => name));
    expect(open, "sections with enable_signup = true").toEqual(["auth.email"]);
  });

  it("A-91, amended 2026-10-31 — public sign-up is off globally, and the email provider is on for sign-in", () => {
    expect(
      setting("auth", "enable_signup"),
      "[auth].enable_signup must be false: it is the global switch (GOTRUE_DISABLE_SIGNUP) that refuses every public sign-up (A-91)",
    ).toMatch(/=\s*false/);
    expect(
      setting("auth.email", "enable_signup"),
      "[auth.email].enable_signup must be true: the CLI maps it to GOTRUE_EXTERNAL_EMAIL_ENABLED, the email-login switch a store account's password sign-in needs (E-01 d24; A-91, amended 2026-10-31)",
    ).toMatch(/=\s*true/);
  });

  it("anonymous sign-in stays off beside it (A-91)", () => {
    expect(setting("auth", "enable_anonymous_sign_ins")).toMatch(/=\s*false/);
  });
});

// ── docs/build/orders/M1-e2e-sign-in.md rows 3–6 (A-170, A-116, E-01 d33) ──

/** A TOML string or string-array value, as the strings it holds. */
const strings = (line: string | undefined): string[] => [...(line ?? "").replace(/^[^=]*=/, "").matchAll(/"([^"]*)"/g)].map((m) => m[1]!);

/** GoTrue's redirect allow-list glob, as far as these tests need it: `**` any run of characters, `*` any run without a `/` or `.`. */
const globAdmits = (glob: string, url: string): boolean =>
  new RegExp(
    `^${glob
      .split("**")
      .map((part) => part.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\/]/g, "\\$&")).join("[^/.]*"))
      .join(".*")}$`,
  ).test(url);

/** An Auth email template, read from the content_path config.toml gives it (relative to the repository root). */
const template = (kind: "invite" | "recovery") => {
  const path = /"([^"]+)"/.exec(setting(`auth.email.template.${kind}`, "content_path") ?? "")?.[1] ?? "";
  expect(path, `[auth.email.template.${kind}].content_path`).not.toBe("");
  return readFileSync(join(root, path), "utf8");
};

describe("A-170, A-116 — the Auth email templates link to the product's own /auth/confirm?token_hash=…&type=… (row 3)", () => {
  it.each(["invite", "recovery"] as const)("%s.html holds exactly the accept-page link for its type, and no ConfirmationURL", (kind) => {
    const html = template(kind);
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual([`{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${kind}`]);
    expect(html).not.toMatch(/ConfirmationURL/);
  });

  it("each type the templates send is one the accept page verifies (LINK_TYPES, apps/web/lib/auth/port.ts)", () => {
    const port = readFileSync(join(root, "apps/web/lib/auth/port.ts"), "utf8");
    const types = /LINK_TYPES\s*=\s*\[([^\]]*)\]/.exec(port)?.[1] ?? "";
    for (const kind of ["invite", "recovery"]) expect(types).toContain(`"${kind}"`);
  });
});

describe("A-170 — the local site_url and redirect allow-list are aligned with the WebAuthn origin http://localhost:3000 (row 4)", () => {
  const origin = strings(setting("auth.webauthn", "rp_origins"))[0];

  it("rp_origins[0] is http://localhost:3000", () => {
    expect(origin).toBe("http://localhost:3000");
  });

  it("site_url's origin equals rp_origins[0]", () => {
    const site = strings(setting("auth", "site_url"))[0] ?? "";
    expect(new URL(site).origin).toBe(origin);
  });

  it("additional_redirect_urls admits the accept page on that origin", () => {
    const allowed = strings(setting("auth", "additional_redirect_urls"));
    expect(allowed.some((g) => globAdmits(g, `${origin}/auth/confirm`)), allowed.join(", ")).toBe(true);
  });

  it("the glob reading is the one it claims (a guard on the test, not the config)", () => {
    expect(globAdmits("http://localhost:3000/**", "http://localhost:3000/auth/confirm")).toBe(true);
    expect(globAdmits("https://127.0.0.1:3000", "http://localhost:3000/auth/confirm")).toBe(false);
    expect(globAdmits("http://localhost:3000/*", "http://localhost:3000/auth/confirm")).toBe(false);
  });
});

describe("A-170 — the e2e stack runs the local mail container, and the local email rate limit leaves room for a suite (row 5)", () => {
  it("[local_smtp] stays enabled", () => {
    expect(setting("local_smtp", "enabled")).toMatch(/=\s*true\b/);
  });

  it("[auth.rate_limit] email_sent is 100 per hour, the figure sr-talbot approved 2026-11-29", () => {
    expect(setting("auth.rate_limit", "email_sent")).toMatch(/=\s*100\s*$/);
  });
});

describe("E-01 d33 — a Manager or Owner signs in with a passkey and no password; the invitation creates the passkey (row 6)", () => {
  it.each(["invite", "recovery"] as const)("%s.html never says password, and names a passkey", (kind) => {
    const html = template(kind);
    expect(html).not.toMatch(/password/i);
    expect(html).toMatch(/passkey/i);
  });
});

describe("M-04 d38 — an Owner sends a re-enrolment link, and only an Organization's only Owner asks a System Administrator (finding 3, wording settled 2026-11-30 by sr-talbot)", () => {
  const text = () => template("recovery").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  it("recovery.html sends the reader to an Owner, and to Wax Works only if they are the only Owner", () => {
    expect(text()).toContain(
      "If this link has expired, ask an Owner of your shop to send a new one; if you are the only Owner, contact Wax Works.",
    );
  });

  it("recovery.html offers no Owner but the only one a route to Wax Works, and never says the shop has one Owner", () => {
    expect(text()).not.toMatch(/if you are the Owner/i);
    expect(text()).not.toMatch(/your shop's Owner/i);
  });
});
