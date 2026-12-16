-- Parents club isolation v1
--
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this file's
-- presence under supabase/migrations. Owner applies it manually after backup
-- verification and a fresh read-only count of public.parents = 0.
--
-- Adds public.parents.club_id (uuid, NOT NULL, FK to public.club) and rejects
-- members_parents links whose parent and member clubs differ, including when
-- a later update of the link, the parent club, or the member club would make
-- them differ.
--
-- Refuses to run when public.parents already has rows and club_id is absent.
-- Does not backfill, does not assign a default club, and does not update or
-- delete parent, member, profile, or Auth rows.
--
-- Re-run: safe only when club_id is already the expected uuid NOT NULL FK to
-- public.club(id) ON DELETE CASCADE, or when it is absent and the table is
-- empty. Any other shape raises and changes nothing. A successful re-run
-- replaces the three trigger functions and recreates their triggers. It does
-- not rewrite rows.
--
-- Grants and RLS policies are unchanged. Zero-policy RLS remains the access
-- control. Revoking anon/authenticated table DML is a separate security
-- change. EXECUTE on the new trigger functions is revoked from public, anon,
-- and authenticated when those roles exist. The functions are not
-- SECURITY DEFINER.
--
-- CI (.github/workflows/rls-security-tests.yml) quarantines this history and
-- does not apply it. Vercel deploys the app only.

begin;

set local client_min_messages to warning;

do $parents_club_preconditions$
declare
  parent_count bigint;
  club_pk_type text;
  members_club_type text;
  members_club_notnull boolean;
  parents_rls boolean;
  links_rls boolean;
  column_exists boolean;
  column_notnull boolean;
  column_type text;
  fk_matches_club boolean;
  fk_delete text;
  has_club_index boolean;
begin
  if to_regclass('public.club') is null then
    raise exception 'precondition failed: public.club is missing';
  end if;
  if to_regclass('public.parents') is null then
    raise exception 'precondition failed: public.parents is missing';
  end if;
  if to_regclass('public.members') is null then
    raise exception 'precondition failed: public.members is missing';
  end if;
  if to_regclass('public.members_parents') is null then
    raise exception 'precondition failed: public.members_parents is missing';
  end if;

  select t.typname
  into club_pk_type
  from pg_attribute as a
  join pg_class as c on c.oid = a.attrelid
  join pg_namespace as n on n.oid = c.relnamespace
  join pg_type as t on t.oid = a.atttypid
  where n.nspname = 'public'
    and c.relname = 'club'
    and a.attname = 'id'
    and not a.attisdropped;

  if club_pk_type is distinct from 'uuid' then
    raise exception 'precondition failed: public.club.id must be uuid';
  end if;

  select t.typname, a.attnotnull
  into members_club_type, members_club_notnull
  from pg_attribute as a
  join pg_class as c on c.oid = a.attrelid
  join pg_namespace as n on n.oid = c.relnamespace
  join pg_type as t on t.oid = a.atttypid
  where n.nspname = 'public'
    and c.relname = 'members'
    and a.attname = 'club_id'
    and not a.attisdropped;

  if members_club_type is distinct from 'uuid' or members_club_notnull is not true then
    raise exception 'precondition failed: public.members.club_id must be uuid not null';
  end if;

  select c.relrowsecurity
  into parents_rls
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'parents';

  select c.relrowsecurity
  into links_rls
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'members_parents';

  if parents_rls is not true or links_rls is not true then
    raise exception 'precondition failed: RLS must already be enabled on public.parents and public.members_parents';
  end if;

  if exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename in ('parents', 'members_parents')
      and (
        qual = 'true'
        or with_check = 'true'
      )
  ) then
    raise exception 'precondition failed: permissive policy on public.parents or public.members_parents';
  end if;

  select exists (
    select 1
    from pg_attribute as a
    join pg_class as c on c.oid = a.attrelid
    join pg_namespace as n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'parents'
      and a.attname = 'club_id'
      and not a.attisdropped
  )
  into column_exists;

  if not column_exists then
    select count(*) into parent_count from public.parents;
    if parent_count > 0 then
      raise exception
        'precondition failed: public.parents has % row(s). Refusing NOT NULL club_id without an owner-approved backfill. No rows were changed.',
        parent_count;
    end if;

    execute $ddl$
      alter table public.parents
        add column club_id uuid not null
        constraint parents_club_id_fkey
        references public.club (id)
        on delete cascade
    $ddl$;
  else
    select t.typname, a.attnotnull
    into column_type, column_notnull
    from pg_attribute as a
    join pg_class as c on c.oid = a.attrelid
    join pg_namespace as n on n.oid = c.relnamespace
    join pg_type as t on t.oid = a.atttypid
    where n.nspname = 'public'
      and c.relname = 'parents'
      and a.attname = 'club_id'
      and not a.attisdropped;

    select fk.confrelid = 'public.club'::regclass, fk.confdeltype::text
    into fk_matches_club, fk_delete
    from pg_constraint as fk
    join pg_attribute as src
      on src.attrelid = fk.conrelid
     and src.attnum = fk.conkey[1]
    where fk.conrelid = 'public.parents'::regclass
      and fk.contype = 'f'
      and src.attname = 'club_id'
      and fk.conkey[2] is null;

    -- confdeltype 'c' = ON DELETE CASCADE. A different delete action is drift.
    if column_type is distinct from 'uuid'
      or column_notnull is not true
      or fk_matches_club is not true
      or fk_delete is distinct from 'c' then
      raise exception 'precondition failed: public.parents.club_id exists but does not match uuid NOT NULL references public.club(id) on delete cascade';
    end if;
  end if;

  select exists (
    select 1
    from pg_index as idx
    join pg_class as index_rel on index_rel.oid = idx.indexrelid
    join pg_class as table_rel on table_rel.oid = idx.indrelid
    join pg_namespace as n on n.oid = table_rel.relnamespace
    join pg_attribute as col on col.attrelid = table_rel.oid and col.attnum = idx.indkey[0]
    where n.nspname = 'public'
      and table_rel.relname = 'parents'
      and idx.indnkeyatts = 1
      and col.attname = 'club_id'
  )
  into has_club_index;

  if not has_club_index then
    execute 'create index idx_parents_club_id on public.parents (club_id)';
  end if;
end
$parents_club_preconditions$;

comment on column public.parents.club_id is
  'Club that owns this parent contact. Server-derived. Not an Auth profile.';

-- Link insert/update. Locks the member row, then the parent row.
create or replace function public.enforce_members_parents_same_club()
returns trigger
language plpgsql
set search_path = ''
as $fn$
declare
  member_club uuid;
  parent_club uuid;
begin
  select m.club_id
  into member_club
  from public.members as m
  where m.id = new.member_id
  for update;

  select p.club_id
  into parent_club
  from public.parents as p
  where p.id = new.parent_id
  for update;

  if member_club is null or parent_club is null then
    raise exception 'parent link requires an existing member and parent'
      using errcode = '23514';
  end if;

  if member_club <> parent_club then
    raise exception 'cross-club parent link rejected'
      using errcode = '23514';
  end if;

  return new;
end;
$fn$;

-- Parent.club_id change. The parent row is already locked by the UPDATE.
-- Then lock linked members. Reject when any linked member is in another club.
create or replace function public.enforce_parent_club_id_keeps_links()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  if new.club_id is not distinct from old.club_id then
    return new;
  end if;

  perform 1
  from public.members_parents as mp
  join public.members as m on m.id = mp.member_id
  where mp.parent_id = new.id
    and m.club_id is distinct from new.club_id
  for update of m;

  if found then
    raise exception 'parent club change would break a member link'
      using errcode = '23514';
  end if;

  return new;
end;
$fn$;

-- Member.club_id change only. Other member updates do not fire this trigger.
create or replace function public.enforce_member_club_id_keeps_links()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  if new.club_id is not distinct from old.club_id then
    return new;
  end if;

  perform 1
  from public.members_parents as mp
  join public.parents as p on p.id = mp.parent_id
  where mp.member_id = new.id
    and p.club_id is distinct from new.club_id
  for update of p;

  if found then
    raise exception 'member club change would break a parent link'
      using errcode = '23514';
  end if;

  return new;
end;
$fn$;

comment on function public.enforce_members_parents_same_club() is
  'Rejects a members_parents row whose parent and member belong to different clubs.';

comment on function public.enforce_parent_club_id_keeps_links() is
  'Rejects a parent club change that would leave an existing link cross-club.';

comment on function public.enforce_member_club_id_keeps_links() is
  'Rejects a member club change that would leave an existing parent link cross-club.';

drop trigger if exists trg_members_parents_same_club on public.members_parents;
create trigger trg_members_parents_same_club
  before insert or update on public.members_parents
  for each row
  execute function public.enforce_members_parents_same_club();

drop trigger if exists trg_parents_club_id_keeps_links on public.parents;
create trigger trg_parents_club_id_keeps_links
  before update of club_id on public.parents
  for each row
  execute function public.enforce_parent_club_id_keeps_links();

drop trigger if exists trg_members_club_id_keeps_links on public.members;
create trigger trg_members_club_id_keeps_links
  before update of club_id on public.members
  for each row
  execute function public.enforce_member_club_id_keeps_links();

-- New functions only. Table grants and policies are not changed.
revoke all on function public.enforce_members_parents_same_club() from public;
revoke all on function public.enforce_parent_club_id_keeps_links() from public;
revoke all on function public.enforce_member_club_id_keeps_links() from public;

do $parents_club_revoke$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.enforce_members_parents_same_club() from anon';
    execute 'revoke all on function public.enforce_parent_club_id_keeps_links() from anon';
    execute 'revoke all on function public.enforce_member_club_id_keeps_links() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.enforce_members_parents_same_club() from authenticated';
    execute 'revoke all on function public.enforce_parent_club_id_keeps_links() from authenticated';
    execute 'revoke all on function public.enforce_member_club_id_keeps_links() from authenticated';
  end if;
end
$parents_club_revoke$;

commit;
