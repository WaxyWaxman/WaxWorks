// S-01 d2's Create Organization (A-111). The Auth half is a Server Action (A-91).
import { CreateOrganization } from "@/components/admin/create-organization";
import { createOrganizationAction } from "@/app/(auth)/actions/organizations";

export default function CreateOrganizationPage() {
  return <CreateOrganization action={createOrganizationAction} />;
}
