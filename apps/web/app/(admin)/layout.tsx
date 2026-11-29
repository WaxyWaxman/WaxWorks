// S-01 administration area (A-90). Its functions ship at M1; of the area itself
// M1 has Create Organization (A-111) — the rest is post-v1 (§8). The sysadmin
// principal alone sees anything under it (S-01 d1): AdminShell refuses every
// other principal, and sends no session to sign-in.
import { AdminShell } from "@/components/admin/admin-shell";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
