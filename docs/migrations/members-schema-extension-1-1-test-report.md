# Members Schema Extension 1.1 — Test report

## Environment

- Synthetic unit/contract tests: local agent VM
- Isolated Postgres migration apply: optional via `scripts/ci-members-identity-isolated.sh` (skipped when no loopback `SUPABASE_DB_URL` / `DATABASE_URL`)
- Production credentials: **not used**
- Production migration: **not applied**

## Cases

| # | Case | Result |
| --- | --- | --- |
| 1 | Existing members without new fields | PASS (`schema-extension.test` / validate) |
| 2 | Valid OIB | PASS (`oib.ts`) |
| 3 | Leading-zero OIB as text | PASS |
| 4 | Invalid OIB | PASS |
| 5 | Foreign / empty OIB | PASS |
| 6 | Duplicate OIB within one club | Covered by partial unique + isolated SQL (when DB available) |
| 7 | Same OIB across different clubs | Allowed by index design + isolated SQL |
| 8 | Duplicate external_code within one club | Same as 6 |
| 9 | Same external_code across clubs | Allowed |
| 10 | Empty optional values | PASS (normalized to NULL) |
| 11 | Existing member CRUD compatibility | PASS (contract: no select/insert of new columns) |
| 12 | Import Wizard compatibility | PASS (`IMPORT_PRODUCTION_WRITES_ENABLED=false`, `schemaUnsupported`) |

## Constraint behaviour

- Partial unique indexes ignore `NULL` and blank (`btrim(col) <> ''`)
- No DB digit/checksum `CHECK` on `members.oib` (same posture as `club.oib` / `coaches.oib`); checksum remains app-side

## Rollback limitations

Dropping columns destroys any data written after enablement. Drop indexes before columns.

## Remaining risks

- Index build lock on large `members` tables (non-`CONCURRENTLY` inside transactional runners)
- Empty-string writes bypass uniqueness — app must normalize blanks to `NULL`
- Flipping `MEMBERS_IDENTITY_COLUMNS_ENABLED` before the owner applies the migration would break production queries that select/write missing columns
