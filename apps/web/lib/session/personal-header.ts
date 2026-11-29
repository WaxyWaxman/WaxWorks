// The actor header a personal session sends with every call (§6; E-01 d27):
// the holder is the actor, no initials ride along and no terminal is named.
export function personalHeader(user_id: string): { p_actor_user_id: string; p_actor_initials: null; p_terminal_id: null } {
  return { p_actor_user_id: user_id, p_actor_initials: null, p_terminal_id: null };
}
