# RLS / GRANT club hardening v1

## Status

Prepared locally on `cursor/security-rls-grant-hardening-0a5b`.  
**Not applied to production. Not pushed until owner approval.**

## Migration

`supabase/migrations/20261214131815_rls_grant_club_hardening_v1.sql`

## CI isolated verification

Workflow: `.github/workflows/rls-security-tests.yml`

- Trigger: `pull_request` → `main` only (`pull_request_target` unused)
- Permissions: `contents: read`
- Runner: `ubuntu-latest` + Supabase CLI + local Docker stack
- Quarantines full `supabase/migrations` history (repo history ≠ production club baseline)
- Applies `supabase/ci/rls_security/01_production_baseline.sql` (owner-verified production-shaped surface)
- Validates baseline (`02_validate_baseline.sql`) — **fails closed on drift**
- Applies hardening migration
- Catalog + role-matrix checks + JWT anon deny + static contract test
- Isolation: loopback URL checks; refuses production project ref `grvomwpejsgokxcandkr`

Runner script: `scripts/ci-rls-security-run.sh`

## What the migration changes

1. Drops `club_owner_can_update_logo`
2. `REVOKE UPDATE` on `public.club` from `anon` / `authenticated`
3. Revokes `create_club` EXECUTE from `PUBLIC` / `anon` / `authenticated`; grants `service_role`
4. Hardens `create_club` (`search_path = ''`, auth checks)
5. `REVOKE INSERT` on `public.club` from `anon`
6. Revokes `TRUNCATE` / `REFERENCES` / `TRIGGER` on eight priority tables

## What does not change

- Production INSERT policy `allow create_club for users without club`
- Service-role Manager Workspace club update / logo paths
- Password recovery / SMTP / DNS / Vercel
- Role assignments / profile data

## Apply to production (owner only, after CI green)

1. Confirm CI job `RLS security tests` is green on the PR
2. Review SQL
3. Apply migration in production SQL Editor / approved runner
4. Smoke: club settings, logo upload, login, password recovery

## Drift note

Do not re-apply old permissive `using (true)` club policies from `schema.sql`.
