"use server";
// S-01's Auth act (A-91, A-111): Create Organization and its first Owner's invite.
import type { OrganizationCreateInput } from "@waxworks/contracts";
import { createOrganization } from "@/lib/auth-acts/actions";
import { actionDeps } from "./deps";

export async function createOrganizationAction(input: OrganizationCreateInput) {
  return createOrganization(await actionDeps(), input);
}
