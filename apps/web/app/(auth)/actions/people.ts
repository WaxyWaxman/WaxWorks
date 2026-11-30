"use server";
// M-04's Auth acts (A-91, A-114): Add, Send reset, Re-send invite. Each calls
// its definer function first under the caller's own session; the Auth call and
// the write-back follow only on its success (lib/auth-acts/actions.ts).
import type { UserAddInput, UserInviteResendInput, UserResetRequestInput } from "@waxworks/contracts";
import { addPerson, resendInvite, sendReset } from "@/lib/auth-acts/actions";
import { actionDeps } from "./deps";

export async function addPersonAction(input: UserAddInput) {
  return addPerson(await actionDeps(), input);
}

export async function sendResetAction(input: UserResetRequestInput) {
  return sendReset(await actionDeps(), input);
}

export async function resendInviteAction(input: UserInviteResendInput) {
  return resendInvite(await actionDeps(), input);
}
