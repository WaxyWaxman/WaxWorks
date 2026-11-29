"use client";
// A-98: the WaxClient is built once, at the composition root (app/providers.tsx),
// and passed in — here, by context. A test builds its own deps (the in-memory
// fake, the contracts package's ./fake entry) and passes them the same way. Nothing
// below this line reads an environment variable or chooses a client.
import { createContext, useContext, type ReactNode } from "react";
import type { WaxClient } from "@waxworks/contracts";
import type { AuthPort } from "@/lib/auth/port";
import type { Reader } from "./reader";
import type { TerminalStorage } from "@/lib/terminal/terminal";

export interface Deps {
  wax: WaxClient;
  auth: AuthPort;
  reader: Reader;
  /** Where this browser keeps its terminal (E-01 d2). */
  storage: TerminalStorage;
}

const DepsContext = createContext<Deps | null>(null);

export function DepsProvider({ deps, children }: { deps: Deps; children: ReactNode }) {
  return <DepsContext.Provider value={deps}>{children}</DepsContext.Provider>;
}

export function useDeps(): Deps {
  const d = useContext(DepsContext);
  if (!d) throw new Error("useDeps: no DepsProvider above this component (A-98: compose at the root)");
  return d;
}
