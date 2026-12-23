# Parents & Guardians isolated CI

Disposable local Supabase only. Never production, never a remote project, never real club data.

The runner is `scripts/ci-parents-guardians-isolated.sh`.

The runner requires `ISOLATED_SUPABASE_DB_URL`. It parses the URL and accepts only the hostnames `localhost`, `127.0.0.1`, and `::1`. It does not fall back to `SUPABASE_DB_URL`. Ambient PostgreSQL connection variables are cleared before every database command.

## Apply order

1. `supabase/ci/rls_security/01_production_baseline.sql`
2. `supabase/ci/rls_security/02_validate_baseline.sql`
3. `supabase/migrations/20261214131815_rls_grant_club_hardening_v1.sql`
4. `00_prerequisites.sql` — CI-only alignment so the prepared parent migrations can run
5. `supabase/migrations/20261216220000_parents_club_id_v1.sql`
6. Fail unless `public.parents.club_id` is `uuid NOT NULL` with a foreign key to `public.club(id)` on delete cascade
7. `supabase/migrations/20261223110000_parents_guardians_v1.sql`

`00_prerequisites.sql` does not change production. The CI baseline leaves `members.club_id` nullable and omits `parents.email` / `parents.phone`. The club_id migration requires `members.club_id uuid not null`. The guardians RPCs write `parents.email` and `parents.phone`. Those fixture repairs do not establish production schema compatibility.

The workflow quarantines `supabase/migrations` before each `supabase start`, so the isolated database does not auto-apply repo migrations. After the SQL tests, the runner copies the original files back to `supabase/migrations` so the unchanged source contract tests can read them. That copy does not start, reset, or migrate Supabase.

## Rollback

`06_rollback_disposable.sql` is for a freshly initialized isolated database only. It must never run against production or a shared database. The workflow stops local Supabase, empties `supabase/migrations` again, restarts the isolated stack, revalidates the isolated connection, and only then runs rollback.

## Remaining limitations

These isolated database tests do not cover:

- Production schema compatibility
- Excel parsing
- Authenticated manager end-to-end authorization

Database RLS, grant, and RPC checks are not a substitute for live manager authorization tests.
