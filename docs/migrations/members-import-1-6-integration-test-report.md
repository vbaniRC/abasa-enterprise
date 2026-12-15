# Members Import 1.6 / 1.7 — Isolated Integration Test Report

**Status:** Synthetic Postgres only. No production SQL executed.  
**App gate:** `IMPORT_PRODUCTION_WRITES_ENABLED = false`  
**DB gate:** `private.member_import_settings.writes_enabled` default `false` (fail-closed)

## Harness

- Schema: `supabase/ci/members_import_1_6/00_synthetic_schema.sql`
- Draft under test: `docs/migrations/members-import-1-6-bulk-rpc-draft.sql` (applied CI-only)
- Scenarios: `supabase/ci/members_import_1_6/02_scenarios.sql`
- Runner: `scripts/ci-members-import-1-6-isolated.sh`

## Results (Import 1.7 RPC safety)

| Scenario | Title | Status |
|----------|-------|--------|
| 1 | 500 synthetic members atomic success | **PASS** (~54 ms) |
| 2 | Atomic rollback on unique failure | **PASS** |
| 3 | Duplicate OIB within club rejected | **PASS** |
| 4 | Duplicate external_code within club rejected | **PASS** |
| 5 | members_email_key rejects duplicate email | **PASS** |
| 6 | Shared family_contact_email preserved (lowercased) | **PASS** |
| 7 | Cross-club same OIB allowed | **PASS** |
| 8 | Cross-club same external_code allowed | **PASS** |
| 9 | Repeated completed run returns original result | **PASS** |
| 10 | Conflicting fingerprint rejected | **PASS** |
| 11 | Concurrent/in-progress same run_id | **PASS** |
| 12 | Row cap >500 rejected | **PASS** |
| 13 | Unauthorized/unauthenticated rejected | **PASS** |
| 14 | Non-manager forbidden | **PASS** |
| 15 | Server-derived club_id (client ignored) | **PASS** |
| 16 | Email normalized lower on INSERT | **PASS** |
| 17 | Missing name fails entire batch | **PASS** |
| 18 | Ledger RLS + settings not writable by authenticated | **PASS** |
| 19 | Disabled DB gate blocks manager direct RPC | **PASS** |
| 20 | Enabled synthetic import; no Auth/parent side effects | **PASS** |
| 21 | Stale pending run marked failed (no insert) | **PASS** |
| 22 | Completed replay while DB gate disabled | **PASS** |
| 23 | DB gate fail-closed default restored | **PASS** |
| 24 | Mixed-case existing email blocks lowercased import | **PASS** |

**SQL FAIL count:** 0 (24/24)  
**TS contract / integration:** 28/28 PASS (`import-1-6-rpc.contract.test.ts` + `__integration__/import-1-6-integration.test.ts`)

## Explicit safety confirmations

- PRODUCTION IMPORT WRITES DISABLED (`IMPORT_PRODUCTION_WRITES_ENABLED=false`)
- NO PRODUCTION SQL EXECUTED
- NO PRODUCTION DATA MODIFIED
