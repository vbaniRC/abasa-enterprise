# Members Import 1.6 — Agent 3 Integration & Security Test Report

**Branch:** `cursor/members-import-1-6-a3-tests-0a5b`  
**Worktree:** `/agent/repos/abasa-import-1-6-a3`  
**Date:** 2026-12-15  
**Scope:** Isolated synthetic Postgres + pure TS layers only.  
**Safety:** No production Supabase, no restored prod backup, no real GK AURA data.

## Evidence sources

| Layer | Path | Result |
|-------|------|--------|
| SQL harness | `supabase/ci/members_import_1_6/` via `scripts/ci-members-import-1-6-isolated.sh` | Scenarios 1–20 PASS |
| TS integration | `app/dashboard/members/import/_lib/__integration__/import-1-6-integration.test.ts` | Scenarios 21–23 PASS (8/8 tests) |
| Logs | `/opt/cursor/artifacts/import-1-6-sql-run.log`, `import-1-6-ts-integration.log`, `import-1-6-scenario-results.json` | Captured |

## Harness note

The SQL suite applies a **CI-only** RPC harness (`01_import_rpc_harness.sql`) shaped to `IMPORT_1_6_INTERFACE.md` (claim-first, all-or-nothing, fingerprint mismatch, 500 cap, ledger RLS zero policies, `family_contact_email`). Owner draft for production apply remains `docs/migrations/members-import-1-6-bulk-rpc-draft.sql` (**DO NOT APPLY**). Harness SQL is **not** under `supabase/migrations/`.

Integration re-run on foundation branch (2026-12-15): scenarios 1–20 PASS after fresh disposable DB + unique emails for cross-club cases.

## Benchmark

| Metric | Value |
|--------|-------|
| 500-member atomic import (scenario 1) | **48.406 ms** (re-measured integration branch; local disposable Postgres 16). Prior Agent 3: 49.316 ms. |

## Scenario results (merged)

| # | Scenario | Status | Evidence |
|---|----------|--------|----------|
| 1 | 500-member atomic success | **PASS** | SQL; inserted=500; elapsed_ms=49.316 |
| 2 | Atomic rollback on unique failure | **PASS** | SQL; before=after; run status=failed |
| 3 | Duplicate OIB within club rejected | **PASS** | SQL; `idx_members_club_oib_unique` |
| 4 | Duplicate external_code within club rejected | **PASS** | SQL; `idx_members_club_external_code_unique` |
| 5 | `members_email_key` rejects duplicate email | **PASS** | SQL; constraint `members_email_key` |
| 6 | Shared `family_contact_email` allowed | **PASS** | SQL; two siblings same contact email |
| 7 | Cross-club same OIB allowed | **PASS** | SQL |
| 8 | Cross-club same external_code allowed | **PASS** | SQL |
| 9 | Idempotent replay same `run_id` | **PASS** | SQL; `idempotent_replay=true`; no double insert |
| 10 | Fingerprint mismatch rejected | **PASS** | SQL; `fingerprint_mismatch` |
| 11 | Concurrent / claim-first same `run_id` | **PASS** | SQL; pending blocks; completed replays |
| 12 | Row cap >500 rejected | **PASS** | SQL; `row_cap_exceeded` |
| 13 | Unauthenticated rejected | **PASS** | SQL; `unauthenticated` |
| 14 | Non-manager forbidden | **PASS** | SQL; coach → `forbidden` |
| 15 | Server-derived `club_id` (client ignored) | **PASS** | SQL; inserts into manager club A |
| 16 | Blank identity → NULL (no unique clash) | **PASS** | SQL |
| 17 | Missing name fails entire batch | **PASS** | SQL; atomic; count unchanged |
| 18 | Ledger RLS enabled, zero policies | **PASS** | SQL; rls=t policies=0 |
| 19 | No parent table side effects | **PASS** | SQL; parents count unchanged |
| 20 | No `auth.users` side effects | **PASS** | SQL; auth.users count unchanged |
| 21 | `IMPORT_PRODUCTION_WRITES_ENABLED` remains false | **PASS** | TS integration |
| 22 | Persist gate refuses live inserts / no Auth | **PASS** | TS; `persisted=false`; no createMember/auth.admin |
| 23 | Preflight fail-closed on incomplete roster | **PASS** | TS; `rosterComplete=false` blocks all |

**Summary:** 23 PASS / 0 FAIL / 0 SKIPPED (final merged).  
SQL placeholders for 21–23 were `SKIPPED` in the SQL runner only because those checks are owned by the TS suite; final status above is PASS after TS evidence.

## Files added

- `supabase/ci/members_import_1_6/00_synthetic_schema.sql`
- `supabase/ci/members_import_1_6/01_import_rpc_harness.sql`
- `supabase/ci/members_import_1_6/02_scenarios.sql`
- `supabase/ci/members_import_1_6/README.md`
- `scripts/ci-members-import-1-6-isolated.sh`
- `app/dashboard/members/import/_lib/__integration__/import-1-6-integration.test.ts`
- `docs/migrations/members-import-1-6-integration-test-report.md` (copy of this report)

## How to re-run

```bash
IMPORT_1_6_CI_DB_URL=abasa_import_1_6_ci ./scripts/ci-members-import-1-6-isolated.sh
npx --yes tsx --test app/dashboard/members/import/_lib/__integration__/import-1-6-integration.test.ts
```
