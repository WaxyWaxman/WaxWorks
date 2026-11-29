"use client";
// Till screens are client components (A-2). Every screen under this group inherits it,
// inside the app shell: who signed in decides what is drawn (A-87). Store-scoped (E-01 d36).
import { AppShell } from "@/components/shell/app-shell";

export default function TillLayout({ children }: { children: React.ReactNode }) {
  return <AppShell storeScoped>{children}</AppShell>;
}
