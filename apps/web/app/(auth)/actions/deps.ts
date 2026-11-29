import "server-only";
// The composition root of A-91's Server Actions (A-98): the caller's
// WaxClient from the request's cookies, the service-role WaxClient and Auth
// admin port, and the operational log. Built per call, on the server only.
import { headers } from "next/headers";
import { consoleActionLog } from "@/lib/auth/admin-port";
import type { ActionDeps } from "@/lib/admin/actions";
import { ACCEPT } from "@/lib/routes";
import { requestWaxClient } from "@/lib/supabase/server";
import { serviceAuthAdmin, serviceWaxClient } from "@/lib/supabase/service";

export async function actionDeps(): Promise<ActionDeps> {
  const h = await headers();
  // E-01 d35, A-116: every link lands on the accept page of the origin the Owner is using.
  const origin = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? ""}`;
  return { wax: await requestWaxClient(), service: serviceWaxClient(), auth: serviceAuthAdmin(`${origin}${ACCEPT}`), log: consoleActionLog };
}
