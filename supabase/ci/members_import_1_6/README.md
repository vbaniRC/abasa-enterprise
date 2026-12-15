# Members Import 1.6 — isolated CI harness (Agent 3)

Disposable local Postgres only. Never production Supabase, never restored
production backups, never real GK AURA data.

## Layout

| File | Purpose |
|------|---------|
| `00_synthetic_schema.sql` | Minimal members/club/profiles + `members_email_key` + `family_contact_email` + authz stubs |
| `01_import_rpc_harness.sql` | CI-only `import_members_batch` shaped to Import 1.6 contracts (claim-first, atomic, fingerprint, 500 cap) |
| `02_scenarios.sql` | Scenarios 1–20 (SQL) + placeholders 21–23 (TS) |

App-layer scenarios 21–23:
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

- This harness adapts the 1.4 docs draft toward the 1.6 shared interface for
  isolated proof. It is **not** Agent 2’s production draft and must not be
  copied into `supabase/migrations/`.
- When Agent 2’s draft lands under `docs/migrations/`, re-point scenarios at
  that SQL (still CI-only apply) and re-run; do not invent PASS without evidence.
