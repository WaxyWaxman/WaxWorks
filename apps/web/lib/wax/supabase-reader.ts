// The real Reader: selects on row-secured tables, never a write (conventions §4).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/session/actor";
import type { Me, Person, PinHeld, Reader, StoreIdentity } from "./reader";

export function createSupabaseReader(supabase: SupabaseClient): Reader {
  return {
    async lapseSeconds(store_id) {
      const { data } = await supabase.from("store_settings").select("session_lapse_seconds").eq("store_id", store_id).maybeSingle();
      const v = (data as { session_lapse_seconds?: unknown } | null)?.session_lapse_seconds;
      return typeof v === "number" ? v : null;
    },
    async me(user_id): Promise<Me | null> {
      const { data } = await supabase.from("users").select("id, display_name, role, initials").eq("id", user_id).maybeSingle();
      if (!data) return null;
      const row = data as { id: string; display_name: string; role: Role; initials: string | null };
      const { count } = await supabase.from("store_assignments").select("store_id", { count: "exact", head: true }).eq("user_id", user_id);
      return { user_id: row.id, display_name: row.display_name, role: row.role, initials: row.initials, store_count: count ?? 0 };
    },
    async pinHeld(): Promise<PinHeld> {
      // No readable source: user_pins is granted to nobody (§5, A-118) and no
      // contract reports it. Unknown — the order's row 26 is Blocked on it.
      return null;
    },
    async people(): Promise<Person[]> {
      const [users, assignments] = await Promise.all([
        supabase.from("users").select("id, display_name, initials, role, email, active, passkey_enrolled_at, auth_user_id").order("display_name"),
        supabase.from("store_assignments").select("user_id, store_id"),
      ]);
      if (users.error) throw new Error(`users could not be read (${users.error.code ?? "error"})`);
      if (assignments.error) throw new Error(`store_assignments could not be read (${assignments.error.code ?? "error"})`);
      const held = new Map<string, string[]>();
      for (const a of (assignments.data ?? []) as { user_id: string; store_id: string }[]) held.set(a.user_id, [...(held.get(a.user_id) ?? []), a.store_id]);
      type Row = { id: string; display_name: string; initials: string | null; role: Role; email: string | null; active: boolean; passkey_enrolled_at: string | null; auth_user_id: string | null };
      return ((users.data ?? []) as Row[]).map((u) => ({
        user_id: u.id, display_name: u.display_name, initials: u.initials, role: u.role, email: u.email, active: u.active,
        store_ids: held.get(u.id) ?? [], enrolled: u.passkey_enrolled_at !== null, linked: u.auth_user_id !== null,
      }));
    },
    async stores(): Promise<StoreIdentity[]> {
      const { data, error } = await supabase.from("stores").select("id, trading_name, store_number, position, store_account_email");
      if (error) throw new Error(`stores could not be read (${error.code ?? "error"})`);
      type Row = { id: string; trading_name: string; store_number: number | null; position: number | null; store_account_email: string | null };
      return ((data ?? []) as Row[]).map((s) => ({
        store_id: s.id, trading_name: s.trading_name, store_number: s.store_number === null ? null : String(s.store_number),
        position: s.position, store_account_email: s.store_account_email,
      }));
    },
  };
}
