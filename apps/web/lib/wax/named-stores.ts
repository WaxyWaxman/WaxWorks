// The Stores a session may name (finding 31: one helper for the Users area and
// the Stores list). On a personal session the pick's own list —
// session_select_store(null): an Owner every active Store, a Manager their own
// (E-01 d27); on a store session the Store in session, the only Store row it
// may read (§5.1, store_isolation).
import { session_select_store, type WaxClient } from "@waxworks/contracts";
import { personalHeader } from "@/lib/session/personal-header";
import type { Reader } from "./reader";

export interface NamedStore {
  store_id: string;
  trading_name: string;
}

export async function namedStores(wax: WaxClient, reader: Reader, holderId: string | null): Promise<NamedStore[]> {
  if (holderId) return (await session_select_store(wax, { ...personalHeader(holderId), p_store_id: null })).stores;
  return (await reader.stores()).map((s) => ({ store_id: s.store_id, trading_name: s.trading_name }));
}
