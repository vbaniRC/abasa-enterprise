-- Rollback assertions for a disposable isolated database.
-- Production schema compatibility is not verified here.

do $$
declare
  member_count integer;
  parent_count integer;
  link_count integer;
  club_id_ok boolean;
begin
  if to_regclass('public.parent_identities') is not null
     or to_regclass('public.parent_relationship_rules') is not null
     or to_regclass('public.parent_relationship_audit') is not null
     or to_regclass('public.parent_import_batches') is not null then
    raise exception 'ROLLBACK_FAIL: guardians tables remain';
  end if;

  if to_regprocedure('public.apply_parent_import_batch(uuid,text,uuid,jsonb)') is not null
     or to_regprocedure('public.create_parent_contact_and_link(uuid,bigint,text,text,text,text,text)') is not null
     or to_regprocedure('public.max_active_parents_for_club(uuid)') is not null
     or to_regprocedure('public.enforce_members_parents_active_limit()') is not null
     or to_regprocedure('public.enforce_members_parents_keys_immutable()') is not null
     or to_regprocedure('public.touch_parents_updated_at()') is not null then
    raise exception 'ROLLBACK_FAIL: guardians functions remain';
  end if;

  if exists (
    select 1 from pg_trigger
    where tgname in (
      'trg_members_parents_active_limit',
      'trg_members_parents_keys_immutable',
      'trg_parents_updated_at'
    )
      and not tgisinternal
  ) then
    raise exception 'ROLLBACK_FAIL: guardians triggers remain';
  end if;

  if exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname in (
        'parent_relationship_rules_global_uidx',
        'parent_relationship_rules_club_uidx',
        'idx_parent_relationship_audit_club'
      )
  ) then
    raise exception 'ROLLBACK_FAIL: guardians indexes remain';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and (
        (table_name = 'parents' and column_name in ('updated_at', 'identity_id'))
        or (table_name = 'members_parents' and column_name = 'updated_at')
      )
  ) then
    raise exception 'ROLLBACK_FAIL: guardians columns remain';
  end if;

  if to_regclass('public.members') is null
     or to_regclass('public.parents') is null
     or to_regclass('public.members_parents') is null
     or to_regclass('public.club') is null then
    raise exception 'ROLLBACK_FAIL: unrelated baseline tables were removed';
  end if;

  select exists (
    select 1
    from pg_attribute as a
    join pg_class as c on c.oid = a.attrelid
    join pg_namespace as n on n.oid = c.relnamespace
    join pg_type as t on t.oid = a.atttypid
    where n.nspname = 'public'
      and c.relname = 'parents'
      and a.attname = 'club_id'
      and not a.attisdropped
      and t.typname = 'uuid'
      and a.attnotnull
  )
  and exists (
    select 1
    from pg_constraint as fk
    join pg_attribute as src
      on src.attrelid = fk.conrelid
     and src.attnum = fk.conkey[1]
    where fk.conrelid = 'public.parents'::regclass
      and fk.contype = 'f'
      and src.attname = 'club_id'
      and fk.confrelid = 'public.club'::regclass
      and fk.confdeltype = 'c'
  )
  into club_id_ok;

  if club_id_ok is not true then
    raise exception 'ROLLBACK_FAIL: parents.club_id was removed or drifted';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_members_parents_same_club' and not tgisinternal
  ) then
    raise exception 'ROLLBACK_FAIL: same-club trigger was removed';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.members_parents'::regclass
      and contype = 'p'
  ) then
    raise exception 'ROLLBACK_FAIL: members_parents primary key was removed';
  end if;

  select count(*) into member_count from public.members
  where last_name in ('Alpha', 'Beta');
  select count(*) into parent_count from public.parents
  where email = 'rollback.keep@ci.abasa.test';
  select count(*) into link_count
  from public.members_parents mp
  join public.parents p on p.id = mp.parent_id
  where p.email = 'rollback.keep@ci.abasa.test';

  if member_count < 3 then
    raise exception 'ROLLBACK_FAIL: existing members were removed';
  end if;
  if parent_count <> 1 then
    raise exception 'ROLLBACK_FAIL: existing parent record was removed';
  end if;
  if link_count <> 1 then
    raise exception 'ROLLBACK_FAIL: existing parent-child relationship was removed';
  end if;

  raise notice 'ROLLBACK_OK';
end
$$;
