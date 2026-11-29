// The accept page (E-01 steps 8–11, d35, d37): where invitation and
// re-enrolment links land, on the product's own origin —
// `{{ .SiteURL }}/auth/confirm?token_hash=…&type=invite` (A-116, runbook).
import { AcceptInvite } from "@/components/auth/accept-invite";
import type { LinkType } from "@/lib/auth/port";
import { confirmPasskey } from "./actions";

const TYPES: readonly LinkType[] = ["invite", "recovery", "magiclink", "email"];

export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const tokenHash = typeof q.token_hash === "string" && q.token_hash ? q.token_hash : null;
  const type = typeof q.type === "string" && (TYPES as readonly string[]).includes(q.type) ? (q.type as LinkType) : "email";
  return <AcceptInvite tokenHash={tokenHash} type={type} confirm={confirmPasskey} />;
}
