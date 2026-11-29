"use client";
// The composition root (A-98): the one place the app chooses its WaxClient —
// the real one over supabase-js — with the AuthPort, Reader and terminal
// storage beside it. A test composes its own deps with the in-memory fake
// instead; no flag switches between them.
//
// The Supabase client is made on first use, in the browser: screens touch deps
// only in effects and handlers, so a server render never constructs it.
import type { ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WaxClient } from "@waxworks/contracts";
import { createSupabaseWaxClient } from "@waxworks/contracts/supabase";
import { DepsProvider, type Deps } from "@/lib/wax/deps";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { createSupabaseAuthPort } from "@/lib/auth/supabase-port";
import { createSupabaseReader } from "@/lib/wax/supabase-reader";
import type { AuthPort } from "@/lib/auth/port";
import type { Reader } from "@/lib/wax/reader";
import { browserStorage } from "@/lib/terminal/terminal";
import { StaffSessionsProvider } from "@/components/shell/staff-sessions";

let supabase: SupabaseClient | null = null;
const client = () => (supabase ??= createBrowserSupabase());

let wax: WaxClient | null = null;
let auth: AuthPort | null = null;
let reader: Reader | null = null;

const deps: Deps = {
  wax: { rpc: (fn, args) => (wax ??= createSupabaseWaxClient(client())).rpc(fn, args) },
  auth: new Proxy({} as AuthPort, {
    get: (_t, k: keyof AuthPort) => (auth ??= createSupabaseAuthPort(client()))[k],
  }),
  reader: new Proxy({} as Reader, {
    get: (_t, k: keyof Reader) => (reader ??= createSupabaseReader(client()))[k],
  }),
  storage: {
    get: (k) => browserStorage().get(k),
    set: (k, v) => browserStorage().set(k, v),
  },
};

export function Providers({ children }: { children: ReactNode }) {
  return (
    <DepsProvider deps={deps}>
      <StaffSessionsProvider>{children}</StaffSessionsProvider>
    </DepsProvider>
  );
}
