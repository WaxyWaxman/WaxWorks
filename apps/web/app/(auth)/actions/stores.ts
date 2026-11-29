"use server";
// O-01's Auth acts (A-91, A-111): Create Store and the store account reset.
// The password goes from the Owner's form to the Auth call and never to a
// definer function or a log (conventions §5, A-93).
import type { StoreAccountResetInput, StoreCreateInput } from "@waxworks/contracts";
import { createStore, resetStoreAccount } from "@/lib/auth-acts/actions";
import { actionDeps } from "./deps";

export async function createStoreAction(input: StoreCreateInput & { password: string }) {
  return createStore(await actionDeps(), input);
}

export async function resetStoreAccountAction(input: StoreAccountResetInput & { password: string }) {
  return resetStoreAccount(await actionDeps(), input);
}
