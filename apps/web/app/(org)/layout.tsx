// O-01 Organization screen, Owner-only. Its functions ship at M1; the screen is post-v1 (§8).
// Not Store-scoped: Create Store lives here (E-01 d36). E-01 d41's gate still applies.
import { AppShell } from "@/components/shell/app-shell";

export default function OrgLayout({ children }: { children: React.ReactNode }) {
  return <AppShell storeScoped={false}>{children}</AppShell>;
}
