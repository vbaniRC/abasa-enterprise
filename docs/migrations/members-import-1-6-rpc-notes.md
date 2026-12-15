# Members Import 1.6 / 1.7 — Atomic RPC NOTES

**Status:** Draft only. SQL lives under `docs/migrations/` — **DO NOT APPLY** to production.  
**App gate:** `IMPORT_PRODUCTION_WRITES_ENABLED = false` (app never calls the RPC while gated).  
**Database gate:** `private.member_import_settings.writes_enabled` defaults to **false** (fail-closed). Ordinary authenticated users cannot flip it. Direct PostgREST RPC from a club manager cannot bypass a disabled DB gate.

## Supersedes

`members-import-1-4-bulk-rpc-draft.sql` (partial-success / per-row EXCEPTION keep-success).

## Dual enablement (required)

| Layer | Mechanism | Default | Who can change |
|-------|-----------|---------|----------------|
| App | `IMPORT_PRODUCTION_WRITES_ENABLED` | `false` | Code change + deploy |
| Database | `private.member_import_settings.writes_enabled` | `false` | Owner/postgres SQL editor only (no public RPC) |

`import_members_batch` returns `code: writes_disabled` and inserts **zero** members while the DB gate is false. Idempotent replay of an already `completed` / `failed` run is still allowed (read-only; no new member rows, no new claim).

Owner enablement (after apply + separate approval):

```sql
update private.member_import_settings
set writes_enabled = true,
    updated_at = now(),
    updated_note = 'owner enablement <ticket>'
where id;
```

## Transaction / concurrency

| Concern | Behavior |
|---------|----------|
| Atomicity | ALL-OR-NOTHING. Any row failure rolls back every member insert in the batch. |
| Claim-first | `INSERT … status='pending' ON CONFLICT DO NOTHING` on unique `(club_id, run_id)`. No select-then-insert race. |
| In progress | Concurrent retry against a fresh `pending` claim returns `in_progress`. |
| Stale pending | Pending older than **15 minutes** is marked `failed` with `code: stale_pending`. Caller must mint a **new** `run_id` to retry. No automatic re-insert. |
| Replay | Same `(club_id, run_id)` + matching fingerprint returns stored `completed`/`failed` result with `idempotent_replay: true`. |
| Fingerprint mismatch | Replay with different payload → `fingerprint_mismatch` (does not return prior success). |
| Failed re-attempt | Same `run_id` after `failed` **only replays** the stored failure — does not re-run inserts. |

## Fingerprint (server recompute)

Canonical document (`v: 1`):

```json
{
  "v": 1,
  "rows": [ /* sorted by row_number; jsonb keys = length then bytes */ ],
  "clubId": "<server club uuid>"
}
```

Per-row fields (null if blank): `address`, `date_of_birth`, `email` (lower), `external_code`, `family_contact_email` (lower), `first_name`, `gender`, `last_name`, `oib`, `phone`, `row_number`.

Digest: SHA-256 hex of UTF-8 `canonical::text` (Postgres `jsonb::text` / matching TS stable stringify).  
Helpers: `idempotency.ts` → `recomputeImportBatchFingerprint` / `buildCanonicalImportBatchDocument`.

## Email normalization

INSERT path lowercases `email` and `family_contact_email` (trim + lower), matching fingerprint recompute and the case-sensitive `members_email_key`. Before insert, the RPC also rejects case-insensitive collisions against existing `members.email` (`email_case_collision` → atomic batch failure) so mixed-case legacy rows cannot dual-insert under a lowercased value. Family contact values are preserved (never silently dropped); shared family contacts stay non-unique.

## Prerequisites before owner apply

1. Identity columns + partial uniques on `members` (`external_code`, `oib`, …).
2. `private.can_manage_club` / `current_profile_club_id` / `current_profile_id`.
3. Production `members_email_key` — insert email only when non-null; never strip to bypass.
4. **`family_contact_email` column** (Agent 1 draft migration) — listed in RPC INSERT; separate prerequisite.
5. `extensions.digest` (pgcrypto).
6. App gate stays false until after SQL apply + **separate** owner enablement of both gates.

## Security

- `SECURITY DEFINER` + `search_path = ''` + schema-qualified names.
- Apply as `postgres` (Supabase SQL editor default) so DEFINER can insert under members zero-policy RLS.
- Ledger: RLS enabled, **zero policies**; `REVOKE` from `anon` / `authenticated`.
- Settings table: `private.member_import_settings`; `REVOKE ALL` from `anon` / `authenticated`; no enablement RPC.
- `EXECUTE` on `import_members_batch`: `authenticated` + `service_role` (app must use user session, not bare service_role).
- No Auth users, invitations, parent writes, or outbound emails in this RPC.

## App live path (prepared, unreachable)

- While app gate false: dry-run only; never `rpc('import_members_batch')`.
- Future live call must use **user session** (`createMembersAuthClient`), not bare `service_role`.
- Fail closed if any path returns `persisted: true` while gated.
- Cap: **500** rows per RPC (`IMPORT_MEMBERS_BATCH_MAX_ROWS`).
