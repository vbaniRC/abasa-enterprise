# Members Import 1.6 — Atomic RPC NOTES

**Status:** Draft only. SQL lives under `docs/migrations/` — **DO NOT APPLY** to production.  
**Gate:** `IMPORT_PRODUCTION_WRITES_ENABLED = false` (app never calls the RPC while gated).

## Supersedes

`members-import-1-4-bulk-rpc-draft.sql` (partial-success / per-row EXCEPTION keep-success).

## Transaction / concurrency

| Concern | Behavior |
|---------|----------|
| Atomicity | ALL-OR-NOTHING. Any row failure rolls back every member insert in the batch. |
| Claim-first | `INSERT … status='pending' ON CONFLICT DO NOTHING` on unique `(club_id, run_id)`. No select-then-insert race. |
| In progress | Concurrent retry against a `pending` claim returns `in_progress`. |
| Replay | Same `(club_id, run_id)` + matching fingerprint returns stored `completed`/`failed` result with `idempotent_replay: true`. |
| Fingerprint mismatch | Replay with different payload → `fingerprint_mismatch` (does not return prior success). |

## Fingerprint (server recompute)

Canonical document (`v: 1`):

```json
{
  "clubId": "<server club uuid>",
  "rows": [ /* sorted by row_number; object keys alphabetical via jsonb */ ],
  "v": 1
}
```

Per-row fields (null if blank): `address`, `date_of_birth`, `email` (lower), `external_code`, `family_contact_email` (lower), `first_name`, `gender`, `last_name`, `oib`, `phone`, `row_number`.

Digest: SHA-256 hex of UTF-8 `canonical::text` (Postgres `jsonb::text` / matching TS stable stringify).  
Helpers: `idempotency.ts` → `recomputeImportBatchFingerprint` / `buildCanonicalImportBatchDocument`.

## Prerequisites before owner apply

1. Identity columns + partial uniques on `members` (`external_code`, `oib`, …).
2. `private.can_manage_club` / `current_profile_club_id` / `current_profile_id`.
3. Production `members_email_key` — insert email only when non-null; never strip to bypass.
4. **`family_contact_email` column** (Agent 1 draft migration) — listed in RPC INSERT; separate prerequisite.
5. `extensions.digest` (pgcrypto).
6. App gate stays false until after SQL apply + owner enablement.

## App live path (prepared, unreachable)

- While gate false: dry-run only; never `rpc('import_members_batch')`.
- Future live call must use **user session** (`createMembersAuthClient`), not bare `service_role`.
- Fail closed if any path returns `persisted: true` while gated.
- Cap: **500** rows per RPC (`IMPORT_MEMBERS_BATCH_MAX_ROWS`).

## Security

- `SECURITY DEFINER` + `search_path = ''` + schema-qualified names.
- Ledger: RLS enabled, **zero policies**; `REVOKE` from `anon` / `authenticated`.
- No Auth users, invitations, parent writes, or outbound emails in this RPC.
