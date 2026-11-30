// The minimal Stores list and the store account reset (O-01 d3, d6; this
// order's approval, row 31). The reset's Auth half is a Server Action (A-91).
import { StoresList } from "@/components/org/stores-list";
import { resetStoreAccountAction } from "@/app/(auth)/actions/stores";

export default function StoresPage() {
  return <StoresList actions={{ reset: resetStoreAccountAction }} />;
}
