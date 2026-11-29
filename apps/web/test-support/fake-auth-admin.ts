// A test's AuthAdminPort: records every call (method and the arguments a test
// may assert on), mints an Auth user id for each user it creates, and fails a
// method on request with the error class the test names.
//
// It answers as Auth was observed to on the local stack (M-04-U-M1 finding
// 43): an invite to an address whose Auth user exists **unconfirmed** re-sends
// and returns that user's id; to a **confirmed** one it answers `email_exists`.
// `createUser` refuses any address Auth holds. An invited user is unconfirmed
// until accepted; a created store account is confirmed.
import type { ActionLog, AdminResult, AuthAdminPort } from "@/lib/auth/admin-port";

type Method = "invite" | "sendRecovery" | "createUser" | "setPassword" | "signOutEverywhere" | "deleteUser";

export interface FakeAuthAdmin extends AuthAdminPort {
  calls: { method: Method; args: unknown[] }[];
  /** A method listed here answers `{ ok: false, errorClass }` instead of succeeding. */
  failing: Partial<Record<Method, string>>;
  /** The Auth users this fake holds, by email. */
  users: Map<string, string>;
  /** The addresses whose Auth user has confirmed its email (accepted an invite, or a store account). */
  confirmed: Set<string>;
  /** Seed an Auth user Auth already holds for `email`. */
  hold(email: string, authUserId: string, state: "confirmed" | "unconfirmed"): void;
  /**
   * When set, the next user created gets this id — one another row already
   * holds, so the write-back refuses it (`auth_user_in_use`). A contrived
   * collision: real `createUser` always mints a new id; it stands in for any
   * refusal of the write-back after a store account was created (A-169 (2)).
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
  const create = (email: string, confirmed: boolean): AdminResult<{ authUserId: string }> => {
    const id = mint();
    fake.users.set(email, id);
    if (confirmed) fake.confirmed.add(email);
    return { ok: true, authUserId: id };
  };
  const fake: FakeAuthAdmin = {
    calls: [],
    failing: {},
    users: new Map(),
    confirmed: new Set(),
    mintAs: null,
    hold(email, authUserId, state) {
      fake.users.set(email, authUserId);
      if (state === "confirmed") fake.confirmed.add(email);
      else fake.confirmed.delete(email);
    },
    methods: () => fake.calls.map((c) => c.method),
    async invite(email) {
      return run<{ authUserId: string }>("invite", [email], () => {
        const held = fake.users.get(email);
        if (held === undefined) return create(email, false);
        return fake.confirmed.has(email) ? { ok: false, errorClass: "email_exists" } : { ok: true, authUserId: held };
      });
    },
    async sendRecovery(email) {
      return run("sendRecovery", [email], () => ({ ok: true }));
    },
    async createUser(email, password) {
      return run<{ authUserId: string }>("createUser", [email, password], () =>
        fake.users.has(email) ? { ok: false, errorClass: "email_exists" } : create(email, true));
    },
    async setPassword(authUserId, password) {
      return run("setPassword", [authUserId, password], () => ({ ok: true }));
    },
    async signOutEverywhere(email, password) {
      return run("signOutEverywhere", [email, password], () => ({ ok: true }));
    },
    async deleteUser(authUserId) {
      return run("deleteUser", [authUserId], () => {
        for (const [email, id] of fake.users) {
          if (id === authUserId) {
            fake.users.delete(email);
            fake.confirmed.delete(email);
          }
        }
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
