// What a session carries (architecture §5.4, A-87): the principal and its scope,
// minted as claims by the access-token hook. The screen reads them to decide
// which shell to draw; the database reads the same token and decides everything
// that matters (A-4). Nothing here verifies a signature — a forged token reaches
// nothing at the database, and the Server Action verifies with Supabase.

/** `enrolment` is A-117's: a link's session that can create a passkey and nothing else. */
const PRINCIPALS = ["store", "person", "sysadmin", "enrolment"] as const;
export type Principal = (typeof PRINCIPALS)[number];

export interface Claims {
  principal: Principal | null;
  org_id: string | null;
  store_id: string | null;
  /** users.id — a person's, or an enrolling person's; null for a store session and a System Administrator's enrolment (A-147). */
  user_id: string | null;
  /** The Auth user id (JWT `sub`). */
  sub: string | null;
  /** The Auth session id (JWT `session_id`): the same across refreshes, new at every sign-in. */
  session_id: string | null;
}

function text(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

/** Claims from a decoded JWT payload. */
export function claimsFrom(payload: Record<string, unknown>): Claims {
  const p = payload.principal;
  return {
    principal: typeof p === "string" && (PRINCIPALS as readonly string[]).includes(p) ? (p as Principal) : null,
    org_id: text(payload.org_id),
    store_id: text(payload.store_id),
    user_id: text(payload.user_id),
    sub: text(payload.sub),
    session_id: text(payload.session_id),
  };
}

/** Decodes an access token's payload (base64url) without verifying it. */
export function claimsFromAccessToken(token: string): Claims {
  const part = token.split(".")[1] ?? "";
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  try {
    const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    return claimsFrom(JSON.parse(json) as Record<string, unknown>);
  } catch {
    return claimsFrom({});
  }
}
