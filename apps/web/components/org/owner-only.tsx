"use client";
// O-01 d1's second question. Past the manager-only line, the Organization's
// screens ask *is this an Owner?* and refuse a Manager by name — the person is
// known and the secret is not at stake. The write path refuses a Manager by
// role whatever this shows (O-01 d1, M-04 d30).
import type { ReactNode } from "react";
import { useCrossing } from "@/components/pin/manager-line";

const ROLE = { employee: "an Employee", manager: "a Manager", owner: "an Owner" } as const;

export function OwnerOnly({ act, children }: { act: string; children: ReactNode }) {
  const { by } = useCrossing();
  if (by.role !== "owner") {
    return (
      <main className="mx-auto mt-16 w-96">
        <p role="alert" className="text-sm text-destructive">{act} is Owner-only. {by.display_name} is {ROLE[by.role]}.</p>
      </main>
    );
  }
  return <>{children}</>;
}
