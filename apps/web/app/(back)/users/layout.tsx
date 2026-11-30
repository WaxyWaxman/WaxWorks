// M-04's Users area sits behind the manager-only line (A-55, M-04 d24, d31):
// mounted here, in the area's layout, so it is crossed once and not per page.
// A back-office route, server-rendered (A-2); the line itself is a client
// component, since a store session's PIN is typed at the counter.
import { ManagerLine } from "@/components/pin/manager-line";

export default function UsersLayout({ children }: { children: React.ReactNode }) {
  return <ManagerLine area="User administration">{children}</ManagerLine>;
}
