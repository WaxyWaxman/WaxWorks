// The real Reader: selects on row-secured tables, never a write (conventions §4).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/session/actor";
import type { Me, PinHeld, Reader } from "./reader";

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
  };
}
