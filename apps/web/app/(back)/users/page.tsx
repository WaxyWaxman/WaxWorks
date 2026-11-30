// M-04 at M1 (§8): Add, Deactivate, Assign and Set PIN, with Send reset and
// Re-send invite on a person's row (A-114). The Auth acts are Server Actions
// (A-91), passed to the screen as references; everything else is the screen's
// own wrapper call on the composition root's client (A-98).
import { UsersArea } from "@/components/users/users-area";
import { addPersonAction, resendInviteAction, sendResetAction } from "@/app/(auth)/actions/people";

export default function UsersPage() {
  return <UsersArea actions={{ add: addPersonAction, sendReset: sendResetAction, resendInvite: resendInviteAction }} />;
}
