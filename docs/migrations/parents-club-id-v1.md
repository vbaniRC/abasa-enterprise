# Parents club_id v1 — migration runbook

**State: PREPARED.** Local synthetic checks are recorded in the PR. This file is not production approval and not a record of a production apply.

Production execution needs a separate owner approval after backup verification. Merging the preparation PR does not apply SQL. CI quarantines `supabase/migrations` and runs an isolated local Supabase only. Vercel deploys the application and does not run database migrations.

## 1. Filename

`supabase/migrations/20261216220000_parents_club_id_v1.sql`

## 2. Objects affected

- `public.parents.club_id` — `uuid not null` referencing `public.club(id)` `on delete cascade`
- index `idx_parents_club_id` on `public.parents (club_id)`, created only when no single-column `club_id` index already exists
- `public.enforce_members_parents_same_club()` and trigger `trg_members_parents_same_club` on `public.members_parents` (`BEFORE INSERT OR UPDATE`)
- `public.enforce_parent_club_id_keeps_links()` and trigger `trg_parents_club_id_keeps_links` on `public.parents` (`BEFORE UPDATE OF club_id`)
- `public.enforce_member_club_id_keeps_links()` and trigger `trg_members_club_id_keeps_links` on `public.members` (`BEFORE UPDATE OF club_id`)

No change to `members_parents` columns, primary key `(member_id, parent_id)`, RLS policies, or table grants. `EXECUTE` on the three new functions is revoked from `public`, and from `anon` / `authenticated` when those roles exist.

## 3. Preconditions

All of these must already be true. The migration raises and rolls back otherwise.

- `public.club`, `public.parents`, `public.members`, and `public.members_parents` exist
- `public.club.id` is `uuid`
- `public.members.club_id` is `uuid not null`
- RLS is enabled on `public.parents` and `public.members_parents`
- neither table has a policy whose `USING` or `WITH CHECK` expression is `true`
- `public.parents` has **zero rows**, unless `club_id` is already the exact expected column

The referenced club table is `public.club`, which is the table in `schema.sql` and in the live catalog.

## 4. Expected parent-row count

Read-only check on 16 December 2026, evening CET: **0** parent rows, **0** `members_parents` rows, **7** members, **1** club.

Count again immediately before any production apply. If the count is not zero and `club_id` is still absent, stop. Do not invent a backfill. Parent-role profiles are application accounts and are not parent contacts.

## 5. Backup verification

Still required and still incomplete from the earlier audit. Do not apply this SQL until the owner has a verified completed backup for the production project, including backup id and `COMPLETED` status.

## 6. Owner approval

Approval of the preparation PR is not approval to execute the migration. Production SQL needs a separate explicit approval after the backup check and the fresh zero-row count.

## 7. Expected schema after a successful apply

`public.parents` gains `club_id`. Existing columns stay. `members_parents` still has `member_id`, `parent_id`, `relation`, `created_at` and primary key `(member_id, parent_id)`.

A parent insert without `club_id`, or with an unknown club id, is rejected. A link is accepted only when `parents.club_id = members.club_id`. Changing either club id is rejected when that change would leave an existing link cross-club. A same-club parent may link to several members. A member may link to several same-club parents. The primary key still rejects a duplicate pair.

Deleting a club cascades to its parent contacts, the same ownership rule `public.members.club_id` already uses. There are no parent rows today, so a current club delete would not remove parent contacts that do not exist.

## 8. Read-only verification after apply

```sql
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'parents'
  and column_name = 'club_id';

select c.conname, pg_get_constraintdef(c.oid)
from pg_constraint as c
where c.conrelid = 'public.parents'::regclass
  and c.contype = 'f';

select tgname, pg_get_triggerdef(t.oid)
from pg_trigger as t
where t.tgrelid in (
  'public.parents'::regclass,
  'public.members'::regclass,
  'public.members_parents'::regclass
)
  and not t.tgisinternal
  and t.tgname in (
    'trg_members_parents_same_club',
    'trg_parents_club_id_keeps_links',
    'trg_members_club_id_keeps_links'
  );

select c.relname, c.relrowsecurity
from pg_class as c
join pg_namespace as n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('parents', 'members_parents');

select count(*) from public.parents;
select count(*) from public.members_parents;
```

Expected: `club_id` is `uuid` and `NO`; FK to `public.club`; three triggers; RLS still enabled; parent and link counts unchanged by the migration itself.

## 9. Failure handling

The script is one transaction. A precondition error or a later error rolls the transaction back. No partial column is left behind when the failure happens before `COMMIT`.

If `public.parents` has rows and no `club_id`, the error is `precondition failed: public.parents has N row(s)` and the table is unchanged.

## 10. Rollback

Before any parent row or link is written, rollback is:

```sql
begin;
drop trigger if exists trg_members_club_id_keeps_links on public.members;
drop trigger if exists trg_parents_club_id_keeps_links on public.parents;
drop trigger if exists trg_members_parents_same_club on public.members_parents;
drop function if exists public.enforce_member_club_id_keeps_links();
drop function if exists public.enforce_parent_club_id_keeps_links();
drop function if exists public.enforce_members_parents_same_club();
drop index if exists public.idx_parents_club_id;
alter table public.parents drop column if exists club_id;
commit;
```

After contacts exist, dropping `club_id` discards club ownership. Do not drop it as a casual rollback. Restore from the verified backup instead.

## 11. Effects that are hard to undo

- `ON DELETE CASCADE` from `public.club` to `public.parents`. After parents exist, deleting a club deletes those contacts.
- A member or parent whose links exist cannot be moved to another club in one statement. Move is rejected so the links stay valid. There is no data rewrite.
- Re-applying a successful migration replaces the three function bodies. It does not update rows.

## 12. Conditions that block execution

- Any existing `public.parents` row while `club_id` is absent
- `club_id` already present with a different type, nullability, target, or delete action
- missing `public.club`, `public.members`, or `public.members_parents`
- `public.members.club_id` missing, nullable, or not `uuid`
- RLS disabled on `public.parents` or `public.members_parents`
- a `USING (true)` or `WITH CHECK (true)` policy on either table
- backup id and `COMPLETED` status not yet verified
- no separate owner approval to run production SQL

## Re-run and detection

Already applied when `parents.club_id` is `uuid not null`, the foreign key targets `public.club(id)` with `ON DELETE CASCADE`, and the three triggers exist.

A second run on that shape succeeds and only replaces functions and triggers. A second run does not assign clubs and does not delete links.

## What this migration does not do

It does not create Auth users, profiles, invitations, or emails. It does not modify Members Import or Migration B. It does not enable either import write gate. It does not add a permissive RLS policy. It does not revoke existing table privileges; zero-policy RLS remains the deny path for anonymous and authenticated clients.
