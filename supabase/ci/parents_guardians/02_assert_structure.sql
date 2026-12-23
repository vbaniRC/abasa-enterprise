-- Structure assertions after the guardians migration.
-- Fail closed with a clear message.
-- These checks cover the disposable CI database only.

do $$
declare
  missing text;
  rls_count integer;
  policy_count integer;
  club_id_ok boolean;
begin
  if to_regclass('public.parent_identities') is null
     or to_regclass('public.parent_relationship_rules') is null
     or to_regclass('public.parent_relationship_audit') is null
     or to_regclass('public.parent_import_batches') is null then
    raise exception 'STRUCTURE_FAIL: guardians tables missing';
  end if;

  select string_agg(needed, ',')
  into missing
  from (
    values
      ('parents.updated_at'),
      ('parents.identity_id'),
      ('parents.club_id'),
      ('parents.email'),
      ('parents.phone'),
      ('members_parents.updated_at')
  ) as required(needed)
  where not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = split_part(needed, '.', 1)
      and column_name = split_part(needed, '.', 2)
  );
  if missing is not null then
    raise exception 'STRUCTURE_FAIL: missing columns %', missing;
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
      and fk.conkey[2] is null
      and fk.confrelid = 'public.club'::regclass
      and fk.confdeltype = 'c'
  )
  into club_id_ok;

  if club_id_ok is not true then
    raise exception 'STRUCTURE_FAIL: parents.club_id is not uuid NOT NULL references public.club(id) on delete cascade';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'parents_identity_id_fkey'
       or (
         conrelid = 'public.parents'::regclass
         and contype = 'f'
         and pg_get_constraintdef(oid) ilike '%parent_identities%'
       )
  ) then
    raise exception 'STRUCTURE_FAIL: parents.identity_id foreign key missing';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.parent_relationship_audit'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) ilike '%club%'
  ) then
    raise exception 'STRUCTURE_FAIL: parent_relationship_audit club foreign key missing';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.parent_import_batches'::regclass
      and contype = 'u'
      and pg_get_constraintdef(oid) ilike '%club_id%idempotency_key%'
  ) then
    raise exception 'STRUCTURE_FAIL: import idempotency unique constraint missing';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'parent_relationship_rules_global_uidx'
  ) or not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'parent_relationship_rules_club_uidx'
  ) or not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'idx_parent_relationship_audit_club'
  ) then
    raise exception 'STRUCTURE_FAIL: required guardians indexes missing';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_members_parents_active_limit'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname = 'trg_parents_updated_at'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname = 'trg_members_parents_same_club'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgname = 'trg_members_parents_keys_immutable'
      and not tgisinternal
  ) then
    raise exception 'STRUCTURE_FAIL: required triggers missing';
  end if;

  if to_regprocedure('public.max_active_parents_for_club(uuid)') is null
     or to_regprocedure('public.enforce_members_parents_active_limit()') is null
     or to_regprocedure('public.enforce_members_parents_keys_immutable()') is null
     or to_regprocedure('public.touch_parents_updated_at()') is null
     or to_regprocedure('public.create_parent_contact_and_link(uuid,bigint,text,text,text,text,text)') is null
     or to_regprocedure('public.apply_parent_import_batch(uuid,text,uuid,jsonb)') is null then
    raise exception 'STRUCTURE_FAIL: required RPC or helper functions missing';
  end if;

  select count(*)
  into rls_count
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in (
      'parent_identities',
      'parent_relationship_rules',
      'parent_relationship_audit',
      'parent_import_batches',
      'parents',
      'members_parents'
    )
    and c.relrowsecurity;
  if rls_count <> 6 then
    raise exception 'STRUCTURE_FAIL: RLS is not enabled on every parent table';
  end if;

  select count(*)
  into policy_count
  from pg_policies
  where schemaname = 'public'
    and tablename in (
      'parent_identities',
      'parent_relationship_rules',
      'parent_relationship_audit',
      'parent_import_batches',
      'parents',
      'members_parents'
    );
  if policy_count <> 0 then
    raise exception 'STRUCTURE_FAIL: unexpected RLS policies on parent tables';
  end if;

  if has_table_privilege('anon', 'public.parent_identities', 'select')
     or has_table_privilege('anon', 'public.parent_relationship_rules', 'select')
     or has_table_privilege('anon', 'public.parent_relationship_audit', 'select')
     or has_table_privilege('anon', 'public.parent_import_batches', 'select')
     or has_table_privilege('authenticated', 'public.parent_identities', 'select')
     or has_table_privilege('authenticated', 'public.parent_relationship_rules', 'select')
     or has_table_privilege('authenticated', 'public.parent_relationship_audit', 'select')
     or has_table_privilege('authenticated', 'public.parent_import_batches', 'select') then
    raise exception 'STRUCTURE_FAIL: anon or authenticated still has grants on new tables';
  end if;

  if has_function_privilege('anon', 'public.max_active_parents_for_club(uuid)', 'execute')
     or has_function_privilege('anon', 'public.enforce_members_parents_active_limit()', 'execute')
     or has_function_privilege('anon', 'public.enforce_members_parents_keys_immutable()', 'execute')
     or has_function_privilege('anon', 'public.touch_parents_updated_at()', 'execute')
     or has_function_privilege('anon', 'public.create_parent_contact_and_link(uuid,bigint,text,text,text,text,text)', 'execute')
     or has_function_privilege('anon', 'public.apply_parent_import_batch(uuid,text,uuid,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.max_active_parents_for_club(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.enforce_members_parents_active_limit()', 'execute')
     or has_function_privilege('authenticated', 'public.enforce_members_parents_keys_immutable()', 'execute')
     or has_function_privilege('authenticated', 'public.touch_parents_updated_at()', 'execute')
     or has_function_privilege('authenticated', 'public.create_parent_contact_and_link(uuid,bigint,text,text,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.apply_parent_import_batch(uuid,text,uuid,jsonb)', 'execute') then
    raise exception 'STRUCTURE_FAIL: anon or authenticated can execute guardians functions';
  end if;

  if not has_function_privilege('service_role', 'public.max_active_parents_for_club(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.create_parent_contact_and_link(uuid,bigint,text,text,text,text,text)', 'execute')
     or not has_function_privilege('service_role', 'public.apply_parent_import_batch(uuid,text,uuid,jsonb)', 'execute') then
    raise exception 'STRUCTURE_FAIL: service_role cannot execute guardians RPCs';
  end if;

  if not has_table_privilege('service_role', 'public.parent_identities', 'select')
     or not has_table_privilege('service_role', 'public.parent_relationship_rules', 'select')
     or not has_table_privilege('service_role', 'public.parent_relationship_audit', 'select')
     or not has_table_privilege('service_role', 'public.parent_import_batches', 'select') then
    raise exception 'STRUCTURE_FAIL: service_role cannot read new guardians tables';
  end if;

  if not exists (
    select 1 from public.parent_relationship_rules
    where club_id is null and max_active_parents = 2
  ) then
    raise exception 'STRUCTURE_FAIL: default two-parent rule missing';
  end if;

  raise notice 'STRUCTURE_OK';
end
$$;
