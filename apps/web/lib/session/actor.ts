// The person an action is attributed to. On a store session they are resolved
// from initials by actor_resolve (E-01 d19, d25) and the initials ride along as
// p_actor_initials; on a personal session the actor is the session holder and
// p_actor_initials is null (§6).
export type Role = "employee" | "manager" | "owner";

export interface Actor {
  user_id: string;
  display_name: string;
  role: Role;
  /** As typed and resolved on a store session; null on a personal session. */
  initials: string | null;
}
