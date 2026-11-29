// Where every invite and re-enrolment link lands (E-01 d35, A-116): the accept
// page on the origin the request came from. Supabase Auth honours a redirectTo
// only when its redirect-URL allow-list holds it (A-116), so a forged header
// cannot send a link elsewhere; a configured origin is finding 9's open choice.
import { ACCEPT } from "@/lib/routes";

export function acceptUrl(headers: { get(name: string): string | null }): string {
  const origin = headers.get("origin");
  if (origin) return `${origin}${ACCEPT}`;
  const host = headers.get("host");
  if (!host) throw new Error("the request names no origin and no host: no accept URL to send (A-116)");
  return `${headers.get("x-forwarded-proto") ?? "https"}://${host}${ACCEPT}`;
}
