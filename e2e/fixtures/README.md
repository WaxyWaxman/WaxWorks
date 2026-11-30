# Fixtures

One helper per register **Needs** entry (A-85), seeding through the actor's
surface or `supabase/seed.sql` — never a direct table write (A-4).
The one exception is A-170's global setup: it does the seed's Auth half through
A-91's admin calls and `auth_user_link` on the local stack, and may read seeded
rows through the local CLI. Its one write is A-171's: the fabricated System
Administrator's `enrolment_open_until`, as `postgres`, on the local stack only. Empty until
`/qa automate` writes the first spec.
