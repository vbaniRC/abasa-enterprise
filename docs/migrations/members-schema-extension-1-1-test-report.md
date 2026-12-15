# Members Schema Extension 1.1 — Test report

Synthetic data only. No production SQL apply. No import writes enabled.

## Environment

- Synthetic unit/contract tests: local agent VM
- Isolated Postgres: `scripts/members-identity-fields-isolated-migration-check.sh` (self-contained temp DB; refuses production host `grvomwpejsgokxcandkr`)
- Optional harness: `scripts/ci-members-identity-isolated.sh` (skips without loopback URL)
- Production credentials: **not used**
- Production migration: **not applied**

## What was run

| Check | Result |
| --- | --- |
| `members-schema-extension-1-1.contract.test.ts` (validation suite) | PASS |
| `members-schema-extension-1-1-contract.test.ts` (migration shape) | PASS |
| `schema-extension.contract.test.ts` / `schema-extension.test.ts` | PASS |
| `oib.test.ts` / `validate.test.ts` / `gender.test.ts` / `execute.test.ts` | PASS |
| Isolated migration (ambient env with production Supabase URL) | FAIL expected — `refused_production_host_…` |
| Isolated migration (production env unset; local Postgres) | PASS (Agent 3 + re-run after integration) |
| Docker / supabase CLI local stack | NOT RUN |

## Cases

| # | Case | Result |
| --- | --- | --- |
| 1 | Existing members without new fields | PASS |
| 2 | Valid OIB | PASS |
| 3 | Leading-zero OIB as text | PASS |
| 4 | Invalid OIB | PASS |
| 5 | Foreign / empty OIB | PASS |
| 6 | Duplicate OIB within one club | PASS (isolated SQL unique violation) |
| 7 | Same OIB across different clubs | PASS (allowed) |
| 8 | Duplicate external_code within one club | PASS (isolated SQL) |
| 9 | Same external_code across clubs | PASS (allowed) |
| 10 | Empty optional values | PASS (normalized to NULL) |
| 11 | Existing member CRUD compatibility | PASS (no select/insert of new columns) |
| 12 | Import Wizard compatibility | PASS (writes off + schemaUnsupported) |

## Constraint behaviour

- Partial unique indexes ignore `NULL` and blank (`btrim(col) <> ''`)
- No DB digit/checksum `CHECK` on `members.oib` (same posture as `club.oib` / `coaches.oib`); checksum remains app-side

## Rollback limitations

Dropping columns destroys any data written after enablement. Drop indexes before columns.

## Remaining risks

- Index build lock on large `members` tables (non-`CONCURRENTLY` inside transactional runners)
- Empty-string writes bypass uniqueness — app must normalize blanks to `NULL`
- Flipping `MEMBERS_IDENTITY_COLUMNS_ENABLED` before the owner applies the migration would break production queries that select/write missing columns
