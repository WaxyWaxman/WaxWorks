import "server-only";
// The composition root of A-91's Server Actions (A-98): the caller's
// WaxClient from the request's cookies, the service-role WaxClient and Auth
// admin port, and the operational log. Built per call, on the server only.
//
// The service role is reached lazily — on the first auth_user_link call — so an
// act that needs no write-back (an Employee's Add, a refused function) never
// reads the key at all.
import { headers } from "next/headers";
import type { WaxClient } from "@waxworks/contracts";
import { consoleActionLog } from "@/lib/auth/admin-port";
import { acceptUrl } from "@/lib/auth/accept-url";
import type { ActionDeps } from "@/lib/auth-acts/actions";
import { requestWaxClient } from "@/lib/supabase/server";
import { serviceAuthAdmin, serviceWaxClient } from "@/lib/supabase/service";

const lazyService: WaxClient = { rpc: (fn, args) => serviceWaxClient().rpc(fn, args) };

export async function actionDeps(): Promise<ActionDeps> {
  const h = await headers();
  // E-01 d35, A-116: every link lands on the accept page of the origin the Owner is using.
  return { wax: await requestWaxClient(), service: lazyService, auth: serviceAuthAdmin(acceptUrl(h)), log: consoleActionLog };
}
