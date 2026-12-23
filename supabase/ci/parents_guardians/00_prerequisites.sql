-- CI-only alignment for Parents & Guardians isolated tests.
-- Never run against production.
--
-- These fixture repairs apply only to the disposable CI database.
-- They do not establish production schema compatibility.
-- Production compatibility remains unverified by this file.
--
-- The owner-verified CI baseline leaves members.club_id nullable and does not
-- include parents.email / parents.phone. The prepared club_id migration
-- requires members.club_id uuid not null. The guardians RPCs write email and
-- phone. This file changes only the disposable CI database, then asserts the
-- repaired shape.

do $$
begin
  if to_regclass('public.members') is null then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: public.members is missing';
  end if;
  if to_regclass('public.parents') is null then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: public.parents is missing';
  end if;
  if to_regclass('public.members_parents') is null then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: public.members_parents is missing';
  end if;
  if to_regclass('public.club') is null then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: public.club is missing';
  end if;

  if exists (select 1 from public.members where club_id is null) then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: members.club_id has null rows';
  end if;
end
$$;

alter table public.members
  alter column club_id set not null;

alter table public.parents
  add column if not exists email text;

alter table public.parents
  add column if not exists phone text;

alter table public.members_parents
  add column if not exists created_at timestamptz default now();

do $$
declare
  members_club_type text;
  members_club_notnull boolean;
  email_type text;
  phone_type text;
  created_at_type text;
  members_fk_ok boolean;
  link_pk_ok boolean;
begin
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
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: members.club_id must be uuid not null';
  end if;

  select exists (
    select 1
    from pg_constraint as fk
    join pg_attribute as src
      on src.attrelid = fk.conrelid
     and src.attnum = fk.conkey[1]
    where fk.conrelid = 'public.members'::regclass
      and fk.contype = 'f'
      and src.attname = 'club_id'
      and fk.conkey[2] is null
      and fk.confrelid = 'public.club'::regclass
  )
  into members_fk_ok;

  if members_fk_ok is not true then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: members.club_id foreign key to public.club is missing';
  end if;

  select t.typname
  into email_type
  from pg_attribute as a
  join pg_class as c on c.oid = a.attrelid
  join pg_namespace as n on n.oid = c.relnamespace
  join pg_type as t on t.oid = a.atttypid
  where n.nspname = 'public'
    and c.relname = 'parents'
    and a.attname = 'email'
    and not a.attisdropped;

  select t.typname
  into phone_type
  from pg_attribute as a
  join pg_class as c on c.oid = a.attrelid
  join pg_namespace as n on n.oid = c.relnamespace
  join pg_type as t on t.oid = a.atttypid
  where n.nspname = 'public'
    and c.relname = 'parents'
    and a.attname = 'phone'
    and not a.attisdropped;

  if email_type is distinct from 'text' or phone_type is distinct from 'text' then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: parents.email and parents.phone must be text';
  end if;

  select t.typname
  into created_at_type
  from pg_attribute as a
  join pg_class as c on c.oid = a.attrelid
  join pg_namespace as n on n.oid = c.relnamespace
  join pg_type as t on t.oid = a.atttypid
  where n.nspname = 'public'
    and c.relname = 'members_parents'
    and a.attname = 'created_at'
    and not a.attisdropped;

  if created_at_type is distinct from 'timestamptz' then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: members_parents.created_at must be timestamptz';
  end if;

  select exists (
    select 1
    from pg_constraint
    where conrelid = 'public.members_parents'::regclass
      and contype = 'p'
      and pg_get_constraintdef(oid) ilike '%member_id%parent_id%'
  )
  into link_pk_ok;

  if link_pk_ok is not true then
    raise exception 'PARENTS_GUARDIANS_PREREQ_FAIL: members_parents primary key (member_id, parent_id) is missing';
  end if;

  raise notice 'PARENTS_GUARDIANS_PREREQ_OK: disposable CI fixture shape only; production schema compatibility is not verified';
end
$$;
