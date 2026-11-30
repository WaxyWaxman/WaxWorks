// O-01's Organization surface at M1 — Create Store and the minimal Stores list
// with the store account reset (A-111; this order's approval, row 31). Reached
// like any manager-locked area — by PIN on a store session, by the session on a
// personal one — and then O-01 d1's second question: is this an Owner?
import { ManagerLine } from "@/components/pin/manager-line";
import { OwnerOnly } from "@/components/org/owner-only";

export default function StoresLayout({ children }: { children: React.ReactNode }) {
  return (
    <ManagerLine area="The Organization">
      <OwnerOnly act="Administering the Organization">{children}</OwnerOnly>
    </ManagerLine>
  );
}
