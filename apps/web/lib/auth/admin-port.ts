// A-91's Auth half: the admin-API calls only the service role may make. A
// Server Action makes them after the definer function has authorized and
// logged the act, and never otherwise. The real port is built over the
// service-role key in lib/supabase/service.ts (server-only); a test passes its
// own (test-support/fake-auth-admin.ts) — the same by-construction choice A-98
// makes for the WaxClient.
//
// Every failure answers an error class and nothing else: A-93 lets the action
// record the class, never the link, the code, the password or the address.

/** `email_exists` is Auth already holding the address (O-01 d14); anything else is a class Auth or the network gave. */
export type AdminFailure = { ok: false; errorClass: string };
export type AdminResult<T extends object = object> = ({ ok: true } & T) | AdminFailure;

export interface AuthAdminPort {
  /** M-04 d29, S-01 d2: Supabase's invite to a new Auth user; the link opens the accept page (E-01 d35, A-116). */
  invite(email: string): Promise<AdminResult<{ authUserId: string }>>;
  /** M-04 d38, A-114: a re-enrolment link to an existing Auth user, opening the same accept page. */
  sendRecovery(email: string): Promise<AdminResult>;
  /** O-01 d3: the store account's Auth user, with the password the Owner typed. */
  createUser(email: string, password: string): Promise<AdminResult<{ authUserId: string }>>;
  /** O-01 d3: a new store account password. */
  setPassword(authUserId: string, password: string): Promise<AdminResult>;
  /** O-01 d3, E-01 d24: every session of the store account ends — the kill switch. */
  signOutEverywhere(email: string, password: string): Promise<AdminResult>;
  /** A-169: an Auth user the write-back refused, deleted so the row stays re-sendable. */
  deleteUser(authUserId: string): Promise<AdminResult>;
}

/** What a Server Action records when an Auth call, the write-back or A-169's deletion fails: the act, the step and the class (A-91, A-93, A-169). */
export interface ActionLog {
  failed(event: { act: string; step: "auth" | "set_password" | "sign_out" | "link" | "cleanup"; error_class: string }): void;
}

/** The operational log (A-92, A-93): one line, the class only. */
export const consoleActionLog: ActionLog = {
  failed(event) {
    console.error(JSON.stringify({ event: "auth_act_failed", act: event.act, step: event.step, error_class: event.error_class }));
  },
};
