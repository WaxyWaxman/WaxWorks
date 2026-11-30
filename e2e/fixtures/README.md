# Fixtures

One helper per register **Needs** entry (A-85), seeding through the actor's
surface or `supabase/seed.sql` — never a direct table write (A-4).
The one exception is A-170's global setup: it does the seed's Auth half through
A-91's admin calls and `auth_user_link` on the local stack, and may read (never
write) seeded rows through the local CLI. Empty until
`/qa automate` writes the first spec.
