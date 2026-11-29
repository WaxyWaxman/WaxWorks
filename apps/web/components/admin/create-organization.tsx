"use client";
// S-01 d2's Create Organization (A-111): the Organization's name and its first
// Owner's name and email — and nothing else, not their initials (S-01 d5), not
// A-154's contact fields (post-v1). There is no public sign-up: this screen,
// behind AdminShell, is the only way an Organization comes to be.
//
// The Server Action calls organization_create under the System Administrator's
// own session, then the Auth invite, then auth_user_link (A-91). The Owner has
// no Store; their first sign-in lands on Create Store (E-01 d36).
import { useState, type FormEvent } from "react";
import type { createOrganization } from "@/lib/admin/actions";
import type { OrganizationCreateInput } from "@waxworks/contracts";
import { useSysadminActor } from "./admin-shell";
import { Button } from "@/components/ui/button";

export type CreateOrganizationAction = (input: OrganizationCreateInput) => ReturnType<typeof createOrganization>;

type Refusal = { key: string; detail: string | null };

function words(r: Refusal): string {
  switch (r.key) {
    case "role_refused":
    case "actor_mismatch":
      return "Only an active System Administrator can create an Organization.";
    case "invalid_input":
    case "email_required":
      return "Check the fields: the Organization's name, the first Owner's name and a valid email are needed.";
    default:
      return "The Organization was not created. Try again.";
  }
}

export function CreateOrganization({ action }: { action: CreateOrganizationAction }) {
  const actor = useSysadminActor();
  const [name, setName] = useState("");
  const [owner, setOwner] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const valid = name.trim() !== "" && owner.trim() !== "" && email.trim() !== "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await action({ p_actor_user_id: actor, p_name: name.trim(), p_owner_name: owner.trim(), p_owner_email: email.trim() });
      if (!r.ok) {
        setError(words(r.refusal));
        return;
      }
      const org = name.trim();
      const who = owner.trim();
      setDone(
        r.invite === "sent" ? `Created ${org}. ${who} was sent an invite.`
        : r.invite === "unusable" ? `Created ${org}, but that email cannot be used for an invite: it already belongs to a WaxWorks account.`
        : `Created ${org}, but the invite to ${who} did not go.`,
      );
      setName("");
      setOwner("");
      setEmail("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto mt-16 w-96">
      <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        <h1 className="text-lg font-semibold">Create Organization</h1>
        <p className="text-sm text-muted-foreground">The first Owner is invited by email. They create its first Store.</p>
        <label className="flex flex-col gap-1 text-sm">
          <span>Organization name</span>
          <input className="rounded-md border px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>First Owner&apos;s name</span>
          <input className="rounded-md border px-3 py-2" value={owner} onChange={(e) => setOwner(e.target.value)} autoComplete="off" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>First Owner&apos;s email</span>
          <input className="rounded-md border px-3 py-2" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {done && <p role="status" className="text-sm">{done}</p>}
        <Button type="submit" disabled={!valid || busy}>Create Organization</Button>
      </form>
    </main>
  );
}
