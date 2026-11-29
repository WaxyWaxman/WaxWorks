// A test's AuthAdminPort: records every call (method and the arguments a test
// may assert on), mints an Auth user id for each user it creates, and fails a
// method on request with the error class the test names.
import type { ActionLog, AdminResult, AuthAdminPort } from "@/lib/auth/admin-port";

type Method = "invite" | "sendRecovery" | "createUser" | "setPassword" | "signOutEverywhere" | "deleteUser";

export interface FakeAuthAdmin extends AuthAdminPort {
  calls: { method: Method; args: unknown[] }[];
  /** A method listed here answers `{ ok: false, errorClass }` instead of succeeding. */
  failing: Partial<Record<Method, string>>;
  /** The Auth users this fake holds, by email. */
  users: Map<string, string>;
  /**
   * When set, the next user created or invited gets this id — one another row
   * already holds, so the write-back refuses it (`auth_user_in_use`) as the
   * real auth_user_link does (A-169's case).
   */
  mintAs: string | null;
  methods(): Method[];
}

export function createFakeAuthAdmin(): FakeAuthAdmin {
  let n = 0;
  const mint = () => {
    if (fake.mintAs) return fake.mintAs;
    return `00000000-0000-4000-9000-${String(++n).padStart(12, "0")}`;
  };
  const make = (email: string): AdminResult<{ authUserId: string }> => {
    if (fake.users.has(email)) return { ok: false, errorClass: "email_exists" };
    const id = mint();
    fake.users.set(email, id);
    return { ok: true, authUserId: id };
  };
  const fake: FakeAuthAdmin = {
    calls: [],
    failing: {},
    users: new Map(),
    mintAs: null,
    methods: () => fake.calls.map((c) => c.method),
    async invite(email) {
      return run<{ authUserId: string }>("invite", [email], () => make(email));
    },
    async sendRecovery(email) {
      return run("sendRecovery", [email], () => ({ ok: true }));
    },
    async createUser(email, password) {
      return run<{ authUserId: string }>("createUser", [email, password], () => make(email));
    },
    async setPassword(authUserId, password) {
      return run("setPassword", [authUserId, password], () => ({ ok: true }));
    },
    async signOutEverywhere(email, password) {
      return run("signOutEverywhere", [email, password], () => ({ ok: true }));
    },
    async deleteUser(authUserId) {
      return run("deleteUser", [authUserId], () => {
        for (const [email, id] of fake.users) if (id === authUserId) fake.users.delete(email);
        return { ok: true };
      });
    },
  };

  function run<T extends object>(method: Method, args: unknown[], ok: () => AdminResult<T>): AdminResult<T> {
    fake.calls.push({ method, args });
    const cls = fake.failing[method];
    return cls ? { ok: false, errorClass: cls } : ok();
  }

  return fake;
}

/** A spy on the actions' operational log. */
export function spyLog(): ActionLog & { events: unknown[] } {
  const events: unknown[] = [];
  return { events, failed: (e) => void events.push(e) };
}
