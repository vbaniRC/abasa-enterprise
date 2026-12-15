# Members Import — Agent interfaces

## Current milestone: Import 1.4 Safe Persistence & Parent Linking

Base: `main` @ `a443b23`. Branch: `cursor/members-import-1-4-safe-persistence-0a5b`.

See `IMPORT_1_4_INTERFACE.md` for locked contracts and ownership.

| Agent | Owns |
|------|------|
| 1 Persistence | `persist-members.ts`, gated execute extensions |
| 2 Parents | `parents.ts`, parent tenancy doc (no applied migrations) |
| 3 Dupes / idempotency | `preflight-recheck.ts`, `idempotency.ts`, RPC draft SQL (docs only) |
| 4 UX | Confirm / Result / summary / execution-report |
| 5 Lead | Integration, security contracts, PR |

## Hard rules

- `IMPORT_PRODUCTION_WRITES_ENABLED = false` (do not flip).
- No migrations / RLS / auth / email execution.
- No real PII in fixtures; no production Supabase writes.
- Never reuse `createMember` for bulk import (Auth coupling).
- Never auto-merge / auto-update members.
- Parent writes stay disabled until club-scoped tenancy is approved.

## Pipeline

parse → map → validate → duplicates (+ evidence) → parent plan → preview → confirm (dry-run) → preflight recheck → execute (gated) → results
