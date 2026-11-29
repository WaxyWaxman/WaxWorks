// Back-office screens are server-rendered (A-2). Every screen under this group inherits it.
// The shell around them is a client component (E-01: the staff session is a browser timer).
import { AppShell } from "@/components/shell/app-shell";

export default function BackOfficeLayout({ children }: { children: React.ReactNode }) {
  return <AppShell storeScoped>{children}</AppShell>;
}
