// A-170's global setup, as A-171 amends it: the seed's Auth half on the local
// stack, then each seeded principal signed in through the product's own pages,
// its session saved as storage state in e2e/.auth/ for later specs.
//
// A Playwright setup project rather than `globalSetup`, so each principal's
// sign-in is a reported step with a trace on failure, and `chromium` waits for
// it through `dependencies`.
//
// Order of work:
//   1. The guard (stack.ts) — before any read or write — then a probe of the
//      server on :3000: a failed store sign-in shows which Supabase it calls,
//      and anything but the guarded stack is refused (#335 review C3).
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
import { KIND, PRINCIPALS, readSaved, storageStatePath, writeSaved, type Kind, type Principal, type Saved } from "./principals";
import { guard, openSysadminWindow, ORIGIN, read, seededIds, sessionCookieName, SYSADMIN_AUTH_USER_ID, type GuardedStack } from "./stack";

/** The seeded addresses (seed.sql; A-173's from M1-seed-3). */
const EMAIL = {
  store: "store@seed.waxworks.test",
  owner: "owner@seed.waxworks.test",
  manager: "manager@seed.waxworks.test",
  /** The seed's fabricated row has no address (A-110); the setup gives its Auth user one under `.test`. */
  sysadmin: "sysadmin@seed.waxworks.test",
  store2: "store2@seed.waxworks.test",
  owner2: "owner2@seed.waxworks.test",
  manager2: "manager2@seed.waxworks.test",
  otherStore: "store@other.waxworks.test",
  otherOwner: "owner@other.waxworks.test",
  otherManager: "manager@other.waxworks.test",
} as const satisfies Record<Principal, string>;

/** The probe's address: no Auth user holds it, so its sign-in is refused and changes nothing. */
const PROBE_EMAIL = "e2e-probe@seed.waxworks.test";

const LABEL: Record<Principal, string> = {
  store: "store account",
  owner: "Owner",
  manager: "Manager",
  sysadmin: "System Administrator",
  store2: "Seed Records Annex store account",
  owner2: "second Owner (Dev Owner Two)",
  manager2: "second Manager (Dev Manager Two)",
  otherStore: "second Organization's store account",
  otherOwner: "second Organization's Owner",
  otherManager: "second Organization's Manager",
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

/** The seeded addresses of one kind, as SQL literals. Every address is a constant above, never input. */
const sqlList = (kind: Exclude<Kind, "sysadmin">) =>
  PRINCIPALS.filter((p) => KIND[p] === kind).map((p) => `'${EMAIL[p]}'`).join(", ");

/** A seeded row as read: its kind in `principal`, and the address that tells principals of one kind apart. */
type ReadRow = Omit<Row, "principal"> & { principal: Kind; email: string | null };

function seededRows(stack: GuardedStack): Map<Principal, Row> {
  const rows = read<ReadRow>(stack, `select 'store' as principal, s.store_account_email as email, s.id::text as row_id, s.auth_user_id::text as auth_user_id, null::boolean as window_open
  from public.stores s where s.store_account_email in (${sqlList("store")})
union all
select u.role, u.email, u.id::text, u.auth_user_id::text, coalesce(u.enrolment_open_until > now(), false)
  from public.users u where (u.role = 'owner' and u.email in (${sqlList("owner")})) or (u.role = 'manager' and u.email in (${sqlList("manager")}))
union all
select 'sysadmin', null, a.auth_user_id::text, (select x.id::text from auth.users x where x.id = a.auth_user_id), null
  from public.system_administrators a where a.auth_user_id = '${SYSADMIN_AUTH_USER_ID}' and a.active`);
  // Back from (kind, address) to the principal: an address names one principal of its kind.
  const out = new Map<Principal, Row>();
  for (const r of rows) {
    const p = PRINCIPALS.find((x) => KIND[x] === r.principal && (r.principal === "sysadmin" || EMAIL[x] === r.email));
    if (p) out.set(p, { principal: p, row_id: r.row_id, auth_user_id: r.auth_user_id, window_open: r.window_open });
  }
  return out;
}

/** Step 2: decide every principal before touching any, or refuse. */
function plan(stack: GuardedStack): Step[] {
  // #335 review C6: the reads run read-only; say so if they do not.
  const [ro] = read<{ ro: string }>(stack, "select current_setting('transaction_read_only') as ro");
  if (ro?.ro !== "on") throw new Error("e2e setup: the CLI's reads did not run read-only (PGOPTIONS was not honoured); refusing to go on");
  const rows = seededRows(stack);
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

/**
 * The session's JWT claims, from the @supabase/ssr cookie the product set
 * (chunked, base64url-encoded). #335 review C3: the cookie must carry the name
 * Supabase gives the guarded stack's URL; any other means the server on :3000
 * talks to another Supabase. (Two loopback stacks share a name, so the probe
 * in beforeAll is what tells their ports apart.)
 */
async function sessionClaims(ctx: BrowserContext, stack: GuardedStack): Promise<Record<string, unknown>> {
  const name = sessionCookieName(stack.url);
  const chunk = (n: string) => Number(/\.(\d+)$/.exec(n)?.[1] ?? -1);
  const cookies = await ctx.cookies(ORIGIN);
  const parts = cookies.filter((c) => c.name === name || new RegExp(`^${name}\\.\\d+$`).test(c.name)).sort((a, b) => chunk(a.name) - chunk(b.name));
  if (!parts.length) {
    const others = cookies.filter((c) => /^sb-.+-auth-token/.test(c.name)).map((c) => c.name);
    throw new Error(
      others.length
        ? `the product set ${others.join(", ")}, not ${name}: the server on ${ORIGIN} is using another Supabase than the guarded stack (${stack.url})`
        : `no Supabase session cookie (${name}) was set on ${ORIGIN}`,
    );
  }
  const raw = decodeURIComponent(parts.map((c) => c.value).join(""));
  const json = raw.startsWith("base64-") ? Buffer.from(raw.slice("base64-".length), "base64url").toString("utf8") : raw;
  const token = (JSON.parse(json) as { access_token?: string }).access_token ?? "";
  return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
}

/** The claims each principal's session must carry (A-87's hook; A-117 `passkey` in amr for a personal session). */
async function expectSignedIn(ctx: BrowserContext, stack: GuardedStack, step: Step): Promise<void> {
  const c = await sessionClaims(ctx, stack);
  const want: Record<Kind, Record<string, unknown>> = {
    store: { principal: "store", store_id: step.row.row_id },
    owner: { principal: "person", user_id: step.row.row_id },
    manager: { principal: "person", user_id: step.row.row_id },
    sysadmin: { principal: "sysadmin", sub: SYSADMIN_AUTH_USER_ID },
  };
  expect(c, `${step.principal}'s session claims`).toMatchObject(want[KIND[step.principal]]);
  if (KIND[step.principal] !== "store") {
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

const newContext = (browser: Browser) => browser.newContext({ baseURL: ORIGIN });

/**
 * #335 review C3, before anything is touched: a store sign-in with an address
 * no Auth user holds. The request it makes shows which Supabase the server on
 * :3000 was built against — a reused server may be on another stack — and it
 * must be the guarded one, port included. The sign-in is refused and writes
 * nothing.
 */
async function probeServer(browser: Browser, stack: GuardedStack): Promise<void> {
  const ctx = await newContext(browser);
  try {
    const page = await ctx.newPage();
    await page.goto("/sign-in");
    await page.getByLabel("Store account email").fill(PROBE_EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(randomBytes(12).toString("base64url"));
    const token = page.waitForRequest((r) => new URL(r.url()).pathname.endsWith("/auth/v1/token"), { timeout: 60_000 });
    await page.getByRole("button", { name: "Sign in the store" }).click();
    const seen = new URL((await token.catch(() => {
      throw new Error(`e2e setup REFUSED (A-170): the server on ${ORIGIN} made no sign-in request, so which Supabase it uses cannot be seen`);
    })).url()).origin;
    if (seen !== new URL(stack.url).origin) {
      throw new Error(`e2e setup REFUSED (A-170): the server on ${ORIGIN} signs in against ${seen}, not the guarded stack ${new URL(stack.url).origin}. Stop that server (a reused one is on another stack) and re-run.`);
    }
    await expect(page.getByRole("alert").filter({ hasText: "That email and password were not accepted." }), "the probe's sign-in is refused").toBeVisible();
  } finally {
    await ctx.close();
  }
}

/** E-01 d24: the store account's email and password at /sign-in. */
async function storeSignIn(browser: Browser, stack: GuardedStack, step: Step, saved: Extract<Saved, { kind: "store" }>): Promise<void> {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Store account email").fill(saved.email);
  await page.getByLabel("Password", { exact: true }).fill(saved.password);
  await page.getByRole("button", { name: "Sign in the store" }).click();
  await leave(page, /^\/sign-in/);
  await expectSignedIn(ctx, stack, step);
  await ctx.storageState({ path: storageStatePath(step.principal) });
  await ctx.close();
}

/**
 * E-01 d35, d37: the invite's token_hash opens the real accept page; the
 * person creates a passkey (A-117's Server Action confirms it, A-166's checks
 * run) and is signed in with it. The credential is exported whatever happens,
 * so a passkey that exists is never lost.
 */
async function acceptInvite(browser: Browser, stack: GuardedStack, step: Step, email: string, authUserId: string, tokenHash: string): Promise<void> {
  const ctx = await newContext(browser);
  const a = await withAuthenticator(ctx);
  try {
    await a.page.goto(`/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=invite`);
    await expect(a.page.getByRole("heading", { name: "Create your passkey" }), "the link opened an enrolment session").toBeVisible({ timeout: 60_000 });
    await a.page.getByRole("button", { name: "Create a passkey" }).click();
    await leave(a.page, /^\/auth\/confirm/);
    await expectSignedIn(ctx, stack, step);
    await ctx.storageState({ path: storageStatePath(step.principal) });
  } finally {
    const [credential] = await a.credentials();
    if (credential) writeSaved(step.principal, { kind: "passkey", email, authUserId, credential });
    await ctx.close();
  }
}

/** E-01 d33: a saved passkey, back in a fresh authenticator, at /sign-in/personal. */
async function passkeySignIn(browser: Browser, stack: GuardedStack, step: Step, saved: Extract<Saved, { kind: "passkey" }>): Promise<void> {
  const ctx = await newContext(browser);
  const a = await withAuthenticator(ctx);
  try {
    await a.add(saved.credential);
    await a.page.goto("/sign-in/personal");
    await a.page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await leave(a.page, /^\/sign-in/);
    await expectSignedIn(ctx, stack, step);
    await ctx.storageState({ path: storageStatePath(step.principal) });
  } finally {
    // The sign count moved; the next run must present the new one.
    const [credential] = await a.credentials();
    if (credential) writeSaved(step.principal, { ...saved, credential });
    await ctx.close();
  }
}

async function enrol(browser: Browser, stack: GuardedStack, step: Step): Promise<void> {
  const p = step.principal;
  if (KIND[p] === "store") {
    // A-170 (1): the Auth half of store_create (A-169 (2)) with a password generated for this run.
    const password = randomBytes(24).toString("base64url");
    const authUserId = await adminCreateUser(stack, { email: EMAIL[p], password, emailConfirm: true });
    await authUserLink(stack, "store", step.row.row_id, authUserId);
    const saved = { kind: "store", email: EMAIL[p], authUserId, password } as const;
    writeSaved(p, saved);
    await storeSignIn(browser, stack, step, saved);
    return;
  }
  if (KIND[p] === "sysadmin") {
    // A-170 (3): the Auth user with the fabricated id, then an invite to it.
    await adminCreateUser(stack, { id: SYSADMIN_AUTH_USER_ID, email: EMAIL.sysadmin });
    const invite = await generateInvite(stack, EMAIL.sysadmin);
    expect(invite.authUserId, "the invite reached the fabricated Auth user").toBe(SYSADMIN_AUTH_USER_ID);
    // A-171: the one table write, after the guard and immediately before enrolling.
    openSysadminWindow(stack);
    await acceptInvite(browser, stack, step, EMAIL.sysadmin, invite.authUserId, invite.tokenHash);
    return;
  }
  // A-170 (2): the Auth half of organization_create / user_add — an invite not mailed, linked as `user`.
  const invite = await generateInvite(stack, EMAIL[p]);
  await authUserLink(stack, "user", step.row.row_id, invite.authUserId);
  await acceptInvite(browser, stack, step, EMAIL[p], invite.authUserId, invite.tokenHash);
  // A-117: the real Server Action recorded the enrolment.
  const [rec] = read<{ enrolled: boolean }>(stack, `select passkey_enrolled_at is not null as enrolled from public.users where id = '${step.row.row_id}'`);
  expect(rec?.enrolled, "A-117: the accept page's Server Action recorded the passkey").toBe(true);
}

setup.describe.configure({ mode: "serial" });

let stack: GuardedStack;
let steps: Step[];

setup.beforeAll(async ({ browser }) => {
  stack = guard(); // 1. before anything else
  await probeServer(browser, stack); // 1. the server on :3000 talks to the guarded stack
  steps = plan(stack); // 2. refuses before touching anything
});

for (const p of PRINCIPALS) {
  setup(`A-170 — the seeded ${LABEL[p]} is signed in through the product`, async ({ browser }) => {
    const step = steps.find((s) => s.principal === p)!;
    const how = step.action === "enrol" ? "enrolled afresh" : "signed in from e2e/.auth/";
    setup.info().annotations.push({ type: "A-170", description: how });
    console.log(`A-170 ${p}: ${how}`);
    if (step.action === "enrol") await enrol(browser, stack, step);
    else if (step.saved.kind === "store") await storeSignIn(browser, stack, step, step.saved);
    else await passkeySignIn(browser, stack, step, step.saved);
  });
}

// A-173 (1), (3): the templated read specs use for the seeded ids, run once here so
// a stack seeded before M1-seed-3 is named before any spec depends on it.
setup("A-173 — the seeded Organizations and Stores are found by name", () => {
  const ids = seededIds(stack);
  expect(ids.stores.seed.orgId, "Seed Records is WaxWorks Dev's").toBe(ids.organizations.dev);
  expect(ids.stores.annex.orgId, "Seed Records Annex is WaxWorks Dev's").toBe(ids.organizations.dev);
  expect(ids.stores.other.orgId, "Other Records is WaxWorks Other's").toBe(ids.organizations.other);
  expect(new Set(Object.values(ids.stores).map((s) => s.id)).size, "three distinct Stores").toBe(3);
});
