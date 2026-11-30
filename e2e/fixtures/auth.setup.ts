// A-170's global setup, as A-171 amends it: the seed's Auth half on the local
// stack, then each seeded principal signed in through the product's own pages,
// its session saved as storage state in e2e/.auth/ for later specs.
//
// A Playwright setup project rather than `globalSetup`, so each principal's
// sign-in is a reported step with a trace on failure, and `chromium` waits for
// it through `dependencies`.
//
// Order of work:
//   1. The guard (stack.ts) — before any read or write.
//   2. The plan: the seeded rows read as `postgres`, compared with e2e/.auth/.
//      Every principal is either enrolled afresh (nothing on the stack, nothing
//      saved) or signed in from what was saved (both agree); anything else is
//      refused with an instruction, before anything is touched. The setup never
//      resets: the local stack is shared (A-170).
//   3. Per principal: store account (A-170 (1)), Owner and Manager (A-170 (2)),
//      System Administrator (A-170 (3), A-171).
import { randomBytes } from "node:crypto";
import { expect, test as setup, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { adminCreateUser, authUserLink, generateInvite } from "./auth-admin";
import { withAuthenticator } from "./passkey";
import { PRINCIPALS, readSaved, storageStatePath, writeSaved, type Principal, type Saved } from "./principals";
import { guard, openSysadminWindow, ORIGIN, read, SYSADMIN_AUTH_USER_ID, type LocalStack } from "./stack";

/** The seeded addresses (seed.sql). */
const EMAIL = {
  store: "store@seed.waxworks.test",
  owner: "owner@seed.waxworks.test",
  manager: "manager@seed.waxworks.test",
  /** The seed's fabricated row has no address (A-110); the setup gives its Auth user one under `.test`. */
  sysadmin: "sysadmin@seed.waxworks.test",
} as const satisfies Record<Principal, string>;

const LABEL: Record<Principal, string> = {
  store: "store account",
  owner: "Owner",
  manager: "Manager",
  sysadmin: "System Administrator",
};

/** A seeded principal as the stack holds it. For the System Administrator, `auth_user_id` is the Auth user with the fabricated id, if one exists. */
interface Row {
  principal: Principal;
  row_id: string;
  auth_user_id: string | null;
  /** Owner and Manager: whether the window the seed's user_add / organization_create opened (A-131) is still open. */
  window_open: boolean | null;
}

type Step = { principal: Principal; row: Row; action: "enrol" } | { principal: Principal; row: Row; action: "reuse"; saved: Saved };

function seededRows(): Map<Principal, Row> {
  const rows = read<Row>(`select 'store' as principal, s.id::text as row_id, s.auth_user_id::text as auth_user_id, null::boolean as window_open
  from public.stores s where s.store_account_email = '${EMAIL.store}'
union all
select u.role, u.id::text, u.auth_user_id::text, coalesce(u.enrolment_open_until > now(), false)
  from public.users u where (u.role, u.email) in (('owner', '${EMAIL.owner}'), ('manager', '${EMAIL.manager}'))
union all
select 'sysadmin', a.auth_user_id::text, (select x.id::text from auth.users x where x.id = a.auth_user_id), null
  from public.system_administrators a where a.auth_user_id = '${SYSADMIN_AUTH_USER_ID}' and a.active`);
  return new Map(rows.map((r) => [r.principal, r]));
}

/** Step 2: decide every principal before touching any, or refuse. */
function plan(): Step[] {
  const rows = seededRows();
  const steps: Step[] = [];
  const problems: string[] = [];
  for (const p of PRINCIPALS) {
    const row = rows.get(p);
    if (!row) {
      problems.push(`${p}: the seeded row is missing (is this stack seeded from supabase/seed.sql?)`);
      continue;
    }
    const saved = readSaved(p);
    if (!row.auth_user_id && !saved) {
      if (row.window_open === false) {
        problems.push(`${p}: not enrolled, and the 24-hour enrolment window the seed's functions opened (A-131) has passed, so its invite would open no session`);
      } else {
        steps.push({ principal: p, row, action: "enrol" });
      }
    } else if (row.auth_user_id && saved && saved.authUserId === row.auth_user_id) {
      steps.push({ principal: p, row, action: "reuse", saved });
    } else if (row.auth_user_id && !saved) {
      problems.push(`${p}: the stack holds its Auth user (${row.auth_user_id}) but e2e/.auth/ saved nothing to sign in with`);
    } else if (!row.auth_user_id && saved) {
      problems.push(`${p}: e2e/.auth/ holds a sign-in for Auth user ${saved.authUserId}, but the stack has none — the stack was reset since it was saved`);
    } else {
      problems.push(`${p}: e2e/.auth/ was saved for Auth user ${saved!.authUserId}, but the stack holds ${row.auth_user_id}`);
    }
  }
  if (problems.length) {
    throw new Error(
      [
        "e2e setup REFUSED (A-170): it cannot sign in from this stack's state, and it never resets the local stack, which is shared.",
        ...problems.map((x) => `  - ${x}`),
        "To start again: if nobody else is using this stack, run `supabase db reset` and delete e2e/.auth/, then re-run. If it is shared, agree that with whoever uses it first.",
      ].join("\n"),
    );
  }
  return steps;
}

/** The session's JWT claims, from the @supabase/ssr cookie the product set (chunked, base64url-encoded). */
async function sessionClaims(context: BrowserContext): Promise<Record<string, unknown>> {
  const chunk = (name: string) => Number(/\.(\d+)$/.exec(name)?.[1] ?? -1);
  const parts = (await context.cookies(ORIGIN))
    .filter((c) => /^sb-[^.]+-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => chunk(a.name) - chunk(b.name));
  if (!parts.length) throw new Error("no Supabase session cookie was set on the product's origin");
  const raw = decodeURIComponent(parts.map((c) => c.value).join(""));
  const json = raw.startsWith("base64-") ? Buffer.from(raw.slice("base64-".length), "base64url").toString("utf8") : raw;
  const token = (JSON.parse(json) as { access_token?: string }).access_token ?? "";
  return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
}

/** The claims each principal's session must carry (A-87's hook; A-117 `passkey` in amr for a personal session). */
async function expectSignedIn(context: BrowserContext, step: Step): Promise<void> {
  const c = await sessionClaims(context);
  const want: Record<Principal, Record<string, unknown>> = {
    store: { principal: "store", store_id: step.row.row_id },
    owner: { principal: "person", user_id: step.row.row_id },
    manager: { principal: "person", user_id: step.row.row_id },
    sysadmin: { principal: "sysadmin", sub: SYSADMIN_AUTH_USER_ID },
  };
  expect(c, `${step.principal}'s session claims`).toMatchObject(want[step.principal]);
  if (step.principal !== "store") {
    expect((c.amr as { method: string }[] | undefined)?.map((m) => m.method), "A-117: a personal session is a passkey's").toContain("passkey");
  }
}

/** Waits for a client-side redirect off `from`; if it never comes, fails with what the page said. */
async function leave(page: Page, from: RegExp): Promise<void> {
  try {
    await page.waitForURL((u) => !from.test(u.pathname), { timeout: 60_000 });
  } catch {
    const said = (await page.getByRole("alert").allTextContents()).join(" | ");
    throw new Error(`still on ${page.url()} — ${said || "the page showed no message"}`);
  }
}

const context = (browser: Browser) => browser.newContext({ baseURL: ORIGIN });

/** E-01 d24: the store account's email and password at /sign-in. */
async function storeSignIn(browser: Browser, step: Step, saved: Extract<Saved, { kind: "store" }>): Promise<void> {
  const ctx = await context(browser);
  const page = await ctx.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Store account email").fill(saved.email);
  await page.getByLabel("Password", { exact: true }).fill(saved.password);
  await page.getByRole("button", { name: "Sign in the store" }).click();
  await leave(page, /^\/sign-in/);
  await expectSignedIn(ctx, step);
  await ctx.storageState({ path: storageStatePath(step.principal) });
  await ctx.close();
}

/**
 * E-01 d35, d37: the invite's token_hash opens the real accept page; the
 * person creates a passkey (A-117's Server Action confirms it, A-166's checks
 * run) and is signed in with it. The credential is exported whatever happens,
 * so a passkey that exists is never lost.
 */
async function acceptInvite(browser: Browser, step: Step, email: string, authUserId: string, tokenHash: string): Promise<void> {
  const ctx = await context(browser);
  const a = await withAuthenticator(ctx);
  try {
    await a.page.goto(`/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=invite`);
    await expect(a.page.getByRole("heading", { name: "Create your passkey" }), "the link opened an enrolment session").toBeVisible({ timeout: 60_000 });
    await a.page.getByRole("button", { name: "Create a passkey" }).click();
    await leave(a.page, /^\/auth\/confirm/);
    await expectSignedIn(ctx, step);
    await ctx.storageState({ path: storageStatePath(step.principal) });
  } finally {
    const [credential] = await a.credentials();
    if (credential) writeSaved(step.principal, { kind: "passkey", email, authUserId, credential });
    await ctx.close();
  }
}

/** E-01 d33: a saved passkey, back in a fresh authenticator, at /sign-in/personal. */
async function passkeySignIn(browser: Browser, step: Step, saved: Extract<Saved, { kind: "passkey" }>): Promise<void> {
  const ctx = await context(browser);
  const a = await withAuthenticator(ctx);
  try {
    await a.add(saved.credential);
    await a.page.goto("/sign-in/personal");
    await a.page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await leave(a.page, /^\/sign-in/);
    await expectSignedIn(ctx, step);
    await ctx.storageState({ path: storageStatePath(step.principal) });
  } finally {
    // The sign count moved; the next run must present the new one.
    const [credential] = await a.credentials();
    if (credential) writeSaved(step.principal, { ...saved, credential });
    await ctx.close();
  }
}

async function enrol(browser: Browser, stack: LocalStack, step: Step): Promise<void> {
  const p = step.principal;
  if (p === "store") {
    // A-170 (1): the Auth half of store_create (A-169 (2)) with a password generated for this run.
    const password = randomBytes(24).toString("base64url");
    const authUserId = await adminCreateUser(stack, { email: EMAIL.store, password, emailConfirm: true });
    await authUserLink(stack, "store", step.row.row_id, authUserId);
    const saved = { kind: "store", email: EMAIL.store, authUserId, password } as const;
    writeSaved(p, saved);
    await storeSignIn(browser, step, saved);
    return;
  }
  if (p === "sysadmin") {
    // A-170 (3): the Auth user with the fabricated id, then an invite to it.
    await adminCreateUser(stack, { id: SYSADMIN_AUTH_USER_ID, email: EMAIL.sysadmin });
    const invite = await generateInvite(stack, EMAIL.sysadmin);
    expect(invite.authUserId, "the invite reached the fabricated Auth user").toBe(SYSADMIN_AUTH_USER_ID);
    // A-171: the one table write, after the guard and immediately before enrolling.
    openSysadminWindow(stack);
    await acceptInvite(browser, step, EMAIL.sysadmin, invite.authUserId, invite.tokenHash);
    return;
  }
  // A-170 (2): the Auth half of organization_create / user_add — an invite not mailed, linked as `user`.
  const invite = await generateInvite(stack, EMAIL[p]);
  await authUserLink(stack, "user", step.row.row_id, invite.authUserId);
  await acceptInvite(browser, step, EMAIL[p], invite.authUserId, invite.tokenHash);
  // A-117: the real Server Action recorded the enrolment.
  const [rec] = read<{ enrolled: boolean }>(`select passkey_enrolled_at is not null as enrolled from public.users where id = '${step.row.row_id}'`);
  expect(rec?.enrolled, "A-117: the accept page's Server Action recorded the passkey").toBe(true);
}

setup.describe.configure({ mode: "serial" });

let stack: LocalStack;
let steps: Step[];

setup.beforeAll(() => {
  stack = guard(); // 1. before anything else
  steps = plan(); // 2. refuses before touching anything
});

for (const p of PRINCIPALS) {
  setup(`A-170 — the seeded ${LABEL[p]} is signed in through the product`, async ({ browser }) => {
    const step = steps.find((s) => s.principal === p)!;
    const how = step.action === "enrol" ? "enrolled afresh" : "signed in from e2e/.auth/";
    setup.info().annotations.push({ type: "A-170", description: how });
    console.log(`A-170 ${p}: ${how}`);
    if (step.action === "enrol") await enrol(browser, stack, step);
    else if (step.saved.kind === "store") await storeSignIn(browser, step, step.saved);
    else await passkeySignIn(browser, step, step.saved);
  });
}
