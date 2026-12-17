# Members Import 1.7 — SQLERRM hardening runbook

This runbook describes a later, separately approved production apply of one SQL file. Merging the documentation, or merging the pull request that added the SQL, is not approval to execute it.

Executable file: `docs/migrations/members-import-1-7-sqlerrm-hardening.sql`

Reviewed SQL blob at the time of this runbook: `c85a7ae2767148f57b8240af26ccb47d063dcfd9`, on commit `6adefc6171c56b0aa48f8f009c7c9301fd003f12`. Before any apply, record the blob again with:

```bash
git rev-parse <approved-commit>:docs/migrations/members-import-1-7-sqlerrm-hardening.sql
```

The apply is allowed only when that blob is the blob named in the written owner approval.

The SQL file is outside `supabase/migrations/`. Pull-request checks, merge, and Vercel do not execute it. Applying it does not import members and does not enable either import write gate.

`docs/migrations/members-import-1-6-bulk-rpc-draft.sql` (Migration B) is not modified and must not be reapplied.

## What the SQL file does

- Replaces `public.import_members_batch(uuid, jsonb, text)` so new failure JSON omits `SQLERRM` and `SQLSTATE`.
- Caught insert failures return `unique_violation`, `invalid_input`, or `import_failed`, with a fixed message, `run_id`, and `imported_count` 0.
- Three `RAISE` statements no longer pass both an exception name and `USING MESSAGE`. In the historical function that combination fails as SQLSTATE `42601` before the intended check runs. Those messages stay internal.
- A non-integer `row_number` returns `invalid_input` before the fingerprint cast and before a ledger claim.
- An outer handler covers failures outside the insert block, returns the same safe JSON, and rolls back that function call.
- Idempotent replay passes stored JSON through `private.member_import_client_result(jsonb)`. That helper removes `detail` and `error_code`. A stored message that matches duplicate-key, invalid-input, constraint, or syntax text is replaced with “Atomic batch failed; no members were inserted.”
- The helper does not `UPDATE` ledger rows. Completed-run fields other than those two keys stay in the returned JSON.
- Signature, `SECURITY DEFINER`, empty `search_path`, manager checks, server club id, the 500-row cap, fingerprint checks, the database write gate, and claim-first inserts stay as in the reviewed historical body.
- `CREATE OR REPLACE` keeps the existing `EXECUTE` grants on `import_members_batch` only when that function already exists. This file does not `GRANT` those privileges again.

The file also contains privilege statements. They are restrictive, and they apply only to the new helper:

- `REVOKE ALL` on `private.member_import_client_result(jsonb)` from `public`
- `REVOKE ALL` on that helper from `anon`
- `REVOKE ALL` on that helper from `authenticated`

There is no `GRANT` in the file. These revokes do not give any role new access. They remove the default execute privilege PostgreSQL would otherwise leave on a newly created function.

### SQL header inconsistency

The header of `docs/migrations/members-import-1-7-sqlerrm-hardening.sql` says the file does not `GRANT` or `REVOKE`. That sentence is wrong. The three `REVOKE ALL` statements above are in the file. This runbook does not edit the SQL file. Correcting that header is a separate documentation change. Do not describe this migration as having no privilege statements.

The same header says “Owner-reviewed SQL”. That label is not execution approval and is not a substitute for the checkpoint in this runbook.

## STOP

Stop and leave the database unchanged when any of these is true:

- Production project identity cannot be confirmed independently of a hostname.
- The live function cannot be read, is missing, or its signature, owner, `SECURITY DEFINER`, `search_path`, executable body, or `EXECUTE` privileges differ from the reviewed baseline.
- The comparison is incomplete, or a hash is being used instead of the full definition.
- Ledger status values, keys, or in-flight claims are outside the assumptions below.
- Either import write gate is true, missing, or unverifiable.
- A fresh backup cannot be verified, or recovery from it is undocumented.
- Any pre-apply checkpoint item is unmet.
- The SQL transaction errors.
- The post-apply definition is not the approved hardened function.
- Application behaviour after a commit is unexpected.

An error before `COMMIT` is rolled back by the open transaction. A problem found after a successful `COMMIT` is not undone by that transaction. Recovery after commit is a separate decision, described below. Do not restore a backup as an automatic next step.

## 1. Production identity

Confirm all of the following from the current Supabase project settings, not from memory and not from a URL alone:

- Project name: `abasa-sport`
- Project reference: `grvomwpejsgokxcandkr`
- The database connected in the SQL editor is that project’s production database
- The session role is an authorised maintenance role, expected to be `postgres`

The reference `grvomwpejsgokxcandkr` is historical evidence from earlier reviews. Match it to the project reference shown in the current Supabase settings. A hostname such as `grvomwpejsgokxcandkr.supabase.co` is not, by itself, proof of project identity.

**STOP** if the name, the reference, the database, or the execution role cannot be confirmed. **STOP** if the connected project is a branch, a preview, or any project other than production `abasa-sport`.

## 2. Live function comparison

Before execution, read the function that is installed now. Do this in the SQL editor. Do not apply the file in the same session.

```sql
select
  n.nspname as schema_name,
  p.proname,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_get_function_result(p.oid) as result_type,
  p.prosecdef as security_definer,
  p.proconfig,
  pg_get_userbyid(p.proowner) as owner
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'import_members_batch';

select pg_get_functiondef(p.oid) as definition
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'import_members_batch'
  and pg_get_function_identity_arguments(p.oid) = 'p_run_id uuid, p_rows jsonb, p_payload_fingerprint text';

select
  coalesce(r.rolname, 'PUBLIC') as grantee,
  a.privilege_type
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as a
left join pg_roles as r on r.oid = a.grantee
where n.nspname = 'public'
  and p.proname = 'import_members_batch'
  and pg_get_function_identity_arguments(p.oid) = 'p_run_id uuid, p_rows jsonb, p_payload_fingerprint text'
  and a.privilege_type = 'EXECUTE';
```

Reviewed baseline, from the historical production definition previously compared with Migration B:

- One function, signature `(p_run_id uuid, p_rows jsonb, p_payload_fingerprint text)`, result `jsonb`
- Owner `postgres`
- `security_definer` true
- `proconfig` is `{search_path=""}`
- `EXECUTE` grantees are `postgres`, `authenticated`, and `service_role`
- `EXECUTE` is not granted to `anon` or `PUBLIC`

Compare the complete `pg_get_functiondef` text with that historical body. The historical body is also the `import_members_batch` function in Migration B. Ignore comments, whitespace, dollar-quote spelling, and header case. Treat any other executable difference as material. Do not accept an MD5, including the historical value `f9ef4eac008c3af0b559c7d8e9adcb19`, as a substitute for reading the definition. That digest is not `md5(pg_get_functiondef(...))` of the pasted body.

**STOP** if the function row is missing, the signature differs, the owner is not `postgres`, `SECURITY DEFINER` is off, `search_path` is not empty, the executable body differs, the `EXECUTE` grantees are not exactly `postgres`, `authenticated`, and `service_role`, or the definition text could not be retrieved. Do not replace a function whose current behaviour has not been verified. A missing function must not be created with this file: `CREATE OR REPLACE` on an absent function would leave PostgreSQL’s default `PUBLIC` execute privilege in place, because this file does not revoke execute on `import_members_batch`.

## 3. Ledger preflight

Run these counts immediately before the apply. They return counts only. Do not select `result`, `message`, `detail`, or row payloads, and do not paste those values into notes, chat, or the repository.

```sql
select count(*) as import_runs
from public.member_import_runs;

select status, count(*) as row_count
from public.member_import_runs
group by status
order by status;

select count(*) as rows_with_unsafe_result
from public.member_import_runs
where result ? 'detail'
   or result ? 'error_code'
   or coalesce(result->>'message', '') ~* '(duplicate key|invalid input syntax|violates[[:space:]]|sqlerrm|syntax error)';

select count(*) as rows_with_unreviewed_keys
from public.member_import_runs
where result is not null
  and exists (
    select 1
    from jsonb_object_keys(result) as object_key
    where object_key not in (
      'ok', 'code', 'run_id', 'idempotent_replay', 'club_id_present',
      'imported_count', 'message', 'rows', 'detail', 'error_code'
    )
  );
```

Record the total, and the pending, completed, and failed counts. A read-only count on 17 December 2026 found 0 rows. That count is historical and is not evidence on the day of the apply.

Reviewed assumptions:

- Status values are only `pending`, `completed`, and `failed`.
- Replay redacts `detail` and `error_code` and a known unsafe `message` without rewriting the stored row.
- A count above zero in `rows_with_unsafe_result` is compatible with that design. Record the count. Do not delete or rewrite those rows. Any cleanup of stored diagnostics needs a separate owner approval.
- Keys outside the list above are not covered by the helper. Replay would return them.

**STOP** if a status other than `pending`, `completed`, or `failed` appears, if `rows_with_unreviewed_keys` is greater than zero, if a `pending` row cannot be explained as an in-flight claim that will be left alone, or if the counts cannot be read. Do not apply while an import is in progress.

## 4. Write gates

Confirm both gates are false immediately before execution. A constant in the repository is not a production reading.

Database gate:

```sql
select id, writes_enabled
from private.member_import_settings;
```

The expected row is `id = true` and `writes_enabled = false`.

Application gate: on the deployed revision, `IMPORT_PRODUCTION_WRITES_ENABLED` in `app/dashboard/members/import/_lib/types.ts` is `false`. Tie that reading to the commit actually serving production. Do not infer it from the default on `main` if production is serving a different commit.

**STOP** if either value is true, if `private.member_import_settings` has no row or more than one row, or if either value cannot be read. This migration does not update that table and does not change the application constant.

## 5. Fresh backup

Take a fresh production backup immediately before the apply and verify that it completed. The earlier backup is not a restore point for this change:

- Project: `abasa-sport`
- Backup ID: `2574606685`
- Timestamp: 16 December 2026, 00:33:05 UTC (01:33 Europe/Zagreb)
- Status: completed physical backup

Record, outside the repository, the backup method, the timestamp, the evidence that it completed and is restorable, where it is stored, what it does not contain, and the person who accepts it. Do not commit backup files, connection strings, or personal data.

A backup without a written recovery approach is not enough. Recovery has to say who may authorise a restore, what later writes would be lost, and that a restore is a separate decision from rolling back this function.

**STOP** if the new backup cannot be verified.

## 6. Isolated test evidence

The disposable test is not production verification and not a staging verification.

| Environment | What it is | Allowed for this test |
| --- | --- | --- |
| Local disposable database | Database name `abasa_import_1_6_ci` on the local PostgreSQL instance | Yes |
| Staging | Any shared non-production Supabase project | No |
| Production | `abasa-sport` / `grvomwpejsgokxcandkr` | No |

On this repository’s local instance the login role `ubuntu` cannot create databases. Run the script as the local `postgres` role:

```bash
sudo -u postgres env IMPORT_1_6_CI_DB_URL=abasa_import_1_6_ci \
  ./scripts/ci-members-import-1-6-isolated.sh
```

The script refuses a URL that contains `grvomwpejsgokxcandkr`. Do not put a production connection string in `IMPORT_1_6_CI_DB_URL`, `DATABASE_URL`, or `SUPABASE_DB_URL`.

The script applies Migration B and then the hardening file on that disposable database, then runs synthetic scenarios. Pull request #63 recorded scenarios 1–34 passed for SQL blob `c85a7ae2767148f57b8240af26ccb47d063dcfd9`. That run is evidence for that blob only. If the blob to be applied is different, repeat the disposable run before asking for execution approval. Do not treat either run as proof that production already has the hardened function.

## 7. Approval checkpoint

Do not paste or run the migration until every line below is true and recorded outside the repository:

1. Production project `abasa-sport` / `grvomwpejsgokxcandkr` is confirmed from current project settings.
2. A fresh backup is verified, with a written recovery approach.
3. The live `pg_get_functiondef` matches the historical baseline.
4. Ledger counts are recorded, and no stop condition in the ledger section is present.
5. Both import gates are false.
6. The exact file `docs/migrations/members-import-1-7-sqlerrm-hardening.sql` was reviewed at the blob named in the approval.
7. Isolated evidence for that same blob was reviewed.
8. The recovery section below was reviewed.
9. No unresolved security finding remains against that SQL blob.
10. The owner has given a separate written approval that names that file and that blob.

Approval to merge a pull request is not approval to execute production SQL. **STOP** if any item is missing.

## 8. Apply

Use one SQL-editor transaction, as `postgres`, and paste only the approved file.

```sql
begin;
-- paste docs/migrations/members-import-1-7-sqlerrm-hardening.sql
commit;
```

**STOP** and `ROLLBACK` if any statement errors. Do not `COMMIT` after an error. A successful “CREATE FUNCTION” notice is not verification. Continue with the post-apply checks before considering the change complete.

## 9. Post-apply verification

Run read-only checks after `COMMIT`. Do not call `import_members_batch` with real member rows. Do not enable either write gate.

Repeat the catalog queries from the live-function section, and add the helper:

```sql
select
  n.nspname,
  p.proname,
  pg_get_function_identity_arguments(p.oid) as identity_arguments,
  pg_get_function_result(p.oid) as result_type,
  p.prosecdef as security_definer,
  p.proconfig,
  pg_get_userbyid(p.proowner) as owner
from pg_proc as p
join pg_namespace as n on n.oid = p.pronamespace
where (n.nspname = 'public' and p.proname = 'import_members_batch')
   or (n.nspname = 'private' and p.proname = 'member_import_client_result');
```

Confirm:

- `import_members_batch(uuid, jsonb, text)` is still the installed signature and still returns `jsonb`.
- `prosecdef` is true for `import_members_batch`, and false for the helper.
- Both have an empty `search_path`.
- `import_members_batch` is still owned by `postgres`.
- Its `EXECUTE` grantees are still exactly `postgres`, `authenticated`, and `service_role`. `anon` and `PUBLIC` remain excluded.
- The helper is revoked from `public`, `anon`, and `authenticated`.
- `pg_get_functiondef` of `import_members_batch` matches the approved SQL file, ignoring comments and whitespace.
- That definition does not build failure JSON with `'detail', SQLERRM` or `'error_code', SQLSTATE`. The assignment `v_caught_message := SQLERRM` is expected and is not disclosure: that variable is used only to classify the missing-name error.
- The helper still removes `detail` and `error_code`.
- The body still has the 500-row cap, the fingerprint comparison, the `ON CONFLICT` claim, the inner insert block, and the database write-gate check.
- `private.member_import_settings.writes_enabled` is still false.
- The deployed application constant `IMPORT_PRODUCTION_WRITES_ENABLED` is still false.

Reading the source cannot prove every runtime SQLSTATE path. Runtime evidence remains the disposable scenarios for the same SQL blob. A new runtime run, if required, belongs on the local disposable database under a separate decision. It is not a production import.

**STOP** if any post-apply item fails. The transaction has already committed, so the failure is not an automatic rollback. Follow the recovery section. Do not run an import to see what happens.

## 10. Failure and recovery

| Situation | When | What to do |
| --- | --- | --- |
| Project, function, ledger, gate, or backup check fails | Before `BEGIN` | Stop. Do not start the transaction. |
| Any SQL error inside the transaction | Before `COMMIT` | `ROLLBACK`. The previous function remains. Stop. Do not retry blindly. |
| Post-apply definition, privileges, or gates are wrong | After `COMMIT` | Stop. Do not import. Do not restore a backup automatically. |
| Application behaviour is unexpected | After `COMMIT` | Stop. Treat it as a post-commit problem. |

A pre-commit `ROLLBACK` undoes only the open transaction. It does not need a backup restore.

After `COMMIT`, putting the previous function back is a new change: `CREATE OR REPLACE` of the verified historical body, not a rerun of Migration B. That restore writes `SQLERRM` into new failure results again. Take a fresh backup before that restore as well, and get a separate approval. The helper may remain installed. It is not granted to client roles. Drop it only after the previous function body, which does not call it, is restored, and only with separate approval.

Restoring a physical backup is not a harmless or immediate rollback. Restoring backup `2574606685`, or any older backup, discards database changes made after that backup and causes downtime. Do not start a restore from this runbook. Any restore requires its own review and a separate authorisation.

## Boundaries

This apply does not modify RLS, indexes, grants on existing objects, or `private.member_import_settings`. It does not create members, parents, or Auth users, and it does not send email. Migration B stays unused.
