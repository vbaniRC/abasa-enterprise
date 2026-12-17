# Members Import 1.7 — SQLERRM hardening runbook

This SQL replaces `public.import_members_batch(uuid, jsonb, text)` so failure responses and newly stored ledger results omit `SQLERRM` and `SQLSTATE`. It also redacts those fields when an older stored result is replayed. It does not update ledger rows.

File: `docs/migrations/members-import-1-7-sqlerrm-hardening.sql`

The file is outside `supabase/migrations/`. Pull-request checks, merge, and Vercel do not execute it. Merging this change does not import members and does not enable either import write gate.

`docs/migrations/members-import-1-6-bulk-rpc-draft.sql` (Migration B) is not modified and must not be reapplied.

## What changes

- Caught insert failures return `unique_violation`, `invalid_input`, or `import_failed`, with a fixed message, `run_id`, and `imported_count` 0.
- Three `RAISE` statements no longer pass both an exception string and `USING MESSAGE`. In the historical function that combination fails as SQLSTATE `42601` (`RAISE option already specified: MESSAGE`) before the intended check runs. The messages stay internal.
- A non-integer `row_number` returns `invalid_input` before the fingerprint cast.
- Unexpected errors outside the insert block return the same safe JSON and roll back the function's work.
- Idempotent replay removes `detail` and `error_code` from the returned JSON. A stored message that looks like a raw database error is replaced with the safe failure sentence.
- Completed-run fields other than those two keys are unchanged.
- Signature, `SECURITY DEFINER`, empty `search_path`, manager checks, server club id, the 500-row cap, fingerprint checks, the write gate, and claim-first inserts stay in place.
- Existing `EXECUTE` grants on `import_members_batch` are left as they are. The new helper `private.member_import_client_result(jsonb)` is revoked from `public`, `anon`, and `authenticated`.

## Ledger precondition (read-only)

Run this in the SQL editor before any production apply. Do not update or delete rows from this check.

```sql
select count(*) as import_runs
from public.member_import_runs;

select count(*) as rows_with_unsafe_result
from public.member_import_runs
where result ? 'detail'
   or result ? 'error_code'
   or coalesce(result->>'message', '') ~* '(duplicate key|invalid input syntax|violates[[:space:]]|sqlerrm|syntax error)';
```

A previous read-only count on 17 December 2026 found 0 import-run rows. That count is not current until this query is run again.

Replay safety does not require rewriting stored rows. The function redacts on read and leaves the stored JSON in place. If `rows_with_unsafe_result` is greater than 0, a separate owner-approved cleanup can delete those keys later. This migration does not do that cleanup.

## Production prerequisites

1. Confirm the project is production `abasa-sport` (`grvomwpejsgokxcandkr`) before connecting.
2. Take a fresh logical backup immediately before the apply. The 16 December 2026 physical backup is not a current snapshot.
3. Run the read-only ledger query above and record both counts.
4. Confirm `private.member_import_settings.writes_enabled` is false.
5. Confirm the application constant `IMPORT_PRODUCTION_WRITES_ENABLED` is still false on the deployed revision.
6. Apply this file only, as `postgres` in the SQL editor, in one transaction.
7. Do not run Migration B. Do not enable either write gate. Do not call the RPC with real member rows.

## Apply

```sql
begin;
-- paste docs/migrations/members-import-1-7-sqlerrm-hardening.sql
commit;
```

After commit, a read-only check:

```sql
select proname, prosecdef
from pg_proc
join pg_namespace n on n.oid = pronamespace
where n.nspname = 'public'
  and proname = 'import_members_batch';
```

`prosecdef` must still be true. Do not select member rows to test it.

## Rollback

Rollback is `CREATE OR REPLACE` of the previous function body (the historical definition, also kept in Migration B). That restore puts `SQLERRM` back into new failure results. It does not drop tables or change grants. Do not roll back by reapplying the whole Migration B file. Take a fresh backup before a rollback as well.

The helper can stay. It is not granted to client roles. Dropping it is optional and only safe after the previous function body, which does not call it, is restored.

## Isolated test

Disposable Postgres only:

```bash
IMPORT_1_6_CI_DB_URL=abasa_import_1_6_ci \
  ./scripts/ci-members-import-1-6-isolated.sh
```

The script applies Migration B on that disposable database, then this hardening file, then the synthetic scenarios. That is not a production apply.
