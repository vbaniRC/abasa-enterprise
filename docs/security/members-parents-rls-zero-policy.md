# Members / parents RLS — zero-policy lock

## Production expectation (confirmed)

| Table | RLS | FORCE RLS | Policies |
| --- | --- | --- | --- |
| `public.members` | enabled | off | **zero** |
| `public.parents` | enabled | off | **zero** |
| `public.members_parents` | enabled | off | **zero** |

Authenticated / anon PostgREST access is denied by RLS when no policies exist.
Application reads/writes use **service_role** plus in-app club scoping.

## Repository expectation

- `schema.sql` must **not** contain `CREATE POLICY … ON public.members|parents|members_parents … USING (true)` (or `WITH CHECK (true)`).
- Historical permissive policies (`authenticated read/write parents`, `authenticated read/write members_parents`) were **removed** from `schema.sql` so a fresh local/CI apply cannot recreate them.
- `supabase/migrations/**` must not reintroduce those permissive policies.
- Contract test: `app/dashboard/_lib/members-parents-rls-zero-policy-contract.test.ts`

## Compatibility implications

- **Local / dump apply:** Applying root `schema.sql` (or `migrations/001_initial_schema.sql` which `\ir`s it) now matches production’s zero-policy surface for these three tables. Code paths that relied on authenticated JWT + permissive RLS against `parents` / `members_parents` will see empty/denied results; use the admin/service client like production.
- **CI baseline:** `supabase/ci/rls_security/01_production_baseline.sql` already models RLS-on / zero policies for `parents` / `payments` / `groups` / `members` / `members_*`. No baseline change required for this lock.
- **Out of scope (still permissive in `schema.sql`):** `public.members_groups` still has historical `USING (true)` authenticated policies. Harden in a later phase; this contract deliberately does not cover that table.

## Do not

- Add executable migrations that `ALTER` production grants/RLS for this phase.
- Re-dump production into `schema.sql` without scrubbing any future permissive policies on these tables.
