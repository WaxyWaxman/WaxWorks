// O-01 d2's Create Store (A-111), and E-01 d36's landing for an Owner whose
// Organization has no Store. The Auth half is a Server Action (A-91).
import { CreateStore } from "@/components/org/create-store";
import { createStoreAction } from "@/app/(auth)/actions/stores";

export default function CreateStorePage() {
  return <CreateStore action={createStoreAction} />;
}
