# Members Import 1.6 / 1.7 — isolated CI harness

Disposable local Postgres only. Never production Supabase, never restored
production backups, never real GK AURA data.

## Layout

| File | Purpose |
|------|---------|
| `00_synthetic_schema.sql` | Minimal members/club/profiles + `members_email_key` + `family_contact_email` + authz stubs + `extensions.digest` |
| `01_import_rpc_harness.sql` | Marker only — production draft is applied by the CI script |
| `02_scenarios.sql` | Scenarios 1–24 against the draft plus the SQLERRM hardening (DB gate, fingerprint, stale pending, …) |
| `03_sqlerrm_hardening.sql` | Scenarios 25–34 for redacted errors, rollback, and replay |

Production draft applied on the disposable database only (not copied into `supabase/migrations/`):

`docs/migrations/members-import-1-6-bulk-rpc-draft.sql`

SQLERRM hardening applied immediately after the draft, still only on that disposable database:

`docs/migrations/members-import-1-7-sqlerrm-hardening.sql`

App-layer gate contracts:

`app/dashboard/members/import/_lib/__integration__/import-1-6-integration.test.ts`

## Run

```bash
# Create disposable DB once (loopback / local only)
createdb abasa_import_1_6_ci   # or: sudo -u postgres createdb -O "$USER" abasa_import_1_6_ci

IMPORT_1_6_CI_DB_URL=abasa_import_1_6_ci \
  ./scripts/ci-members-import-1-6-isolated.sh

npx --yes tsx --test \
  app/dashboard/members/import/_lib/__integration__/import-1-6-integration.test.ts
```

## Notes

- CI applies the **production draft** SQL under `docs/migrations/` against a disposable
  database. That is still **not** a production apply and must not be copied into
  `supabase/migrations/` without owner approval.
- Scenarios compute real SHA-256 fingerprints and toggle
  `private.member_import_settings.writes_enabled` only as the table owner (CI role).
