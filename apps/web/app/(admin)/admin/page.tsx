// Where a System Administrator's session lands (S-01 d4, d13). At M1 the area
// holds Create Organization only (A-111); the rest of S-01 is post-v1 (§8).
import Link from "next/link";
import { CREATE_ORGANIZATION } from "@/lib/routes";

export default function AdminHome() {
  return (
    <main className="mx-auto mt-16 flex w-96 flex-col gap-3">
      <h1 className="text-lg font-semibold">WaxWorks administration</h1>
      <Link className="underline" href={CREATE_ORGANIZATION}>Create Organization</Link>
    </main>
  );
}
