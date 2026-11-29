// The public half of the Supabase configuration (conventions §2.1, A-109):
// read here, at the composition root, and nowhere a wrapper can reach (A-98).
// Both values ship in the client bundle by design; nothing follows from holding
// them (RLS on every read, A-4 on every write).
export function publicSupabaseEnv(): { url: string; publishableKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set (conventions §2.1)");
  }
  return { url, publishableKey };
}
