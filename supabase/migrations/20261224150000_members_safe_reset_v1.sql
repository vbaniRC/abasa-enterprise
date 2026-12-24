-- ABASA Members Safe Reset 1.0
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Do not apply this migration to production from an agent.
-- Production execution requires separate explicit approval.
--
-- Purpose:
--   Owner-only club membership reset that permanently deletes eligible
--   members and deactivates protected members. Historical training records,
--   parent records, groups, coaches, and financial records are preserved.
--
-- Authorization:
--   Only the authenticated OWNER of the caller's club may preflight or execute.
--   OWNER uses the existing signals profiles.is_owner or profiles.role = 'owner'.
--   private.can_manage_club() is not used. admin, superadmin, coach, and other
--   non-owner roles are rejected. Club identity is resolved from auth.uid().
--   Database function ownership does not grant club OWNER access.
--
-- Safety:
--   - Club identity comes from the authenticated profile, never the client.
--   - Writes stay disabled until private.members_safe_reset_settings.writes_enabled is true.
--   - Live foreign-key delete rules are verified inside the database. Mismatch fails closed.
--   - The reset runs in one transaction and rolls back on any failure.
--   - Historical roster and attendance rows are never deleted.
--
-- Rollback considerations:
--   Drop the two public RPCs, the private helpers, and the settings table.
--   Do not drop member, parent, training, payment, or attendance tables.
--   A completed reset is not undone by dropping these functions.

begin;

create schema if not exists private;

create table if not exists private.members_safe_reset_settings (
  id boolean primary key default true check (id),
  writes_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_note text
);

insert into private.members_safe_reset_settings (id, writes_enabled, updated_note)
values (true, false, 'Safe Reset 1.0 default closed')
on conflict (id) do nothing;

revoke all on table private.members_safe_reset_settings from public;
revoke all on table private.members_safe_reset_settings from anon;
revoke all on table private.members_safe_reset_settings from authenticated;

create or replace function private.members_safe_reset_writes_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select s.writes_enabled
      from private.members_safe_reset_settings as s
      where s.id
    ),
    false
  );
$$;

revoke all on function private.members_safe_reset_writes_enabled() from public;
revoke all on function private.members_safe_reset_writes_enabled() from anon;
revoke all on function private.members_safe_reset_writes_enabled() from authenticated;

-- Existing club OWNER definition:
--   profiles.is_owner, set when the club is created, or
--   profiles.role = 'owner'.
-- Manager helpers such as private.can_manage_club() also allow admin and
-- superadmin, so they are not used here.
create or replace function private.members_safe_reset_authorize()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_is_owner boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'Authentication required.'
    );
  end if;

  select
    p.club_id,
    coalesce(p.is_owner, false) or p.role = 'owner'
  into v_club_id, v_is_owner
  from public.profiles as p
  where p.id = v_uid;

  if not found or v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not exists (
    select 1
    from public.club as c
    where c.id = v_club_id
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not coalesce(v_is_owner, false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'Only the club owner can reset club members.'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'club_id', v_club_id
  );
end;
$$;

revoke all on function private.members_safe_reset_authorize() from public;
revoke all on function private.members_safe_reset_authorize() from anon;
revoke all on function private.members_safe_reset_authorize() from authenticated;

create or replace function private.members_safe_reset_fk_delete_rule(
  p_table regclass,
  p_column text,
  p_referenced regclass
)
returns "char"
language sql
stable
security definer
set search_path = ''
as $$
  select c.confdeltype
  from pg_constraint as c
  join pg_attribute as a
    on a.attrelid = c.conrelid
   and a.attnum = any (c.conkey)
  where c.contype = 'f'
    and c.conrelid = p_table
    and c.confrelid = p_referenced
    and a.attname = p_column
  limit 1;
$$;

revoke all on function private.members_safe_reset_fk_delete_rule(regclass, text, regclass) from public;

create or replace function private.members_safe_reset_constraints_ok()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_unexpected integer;
begin
  if to_regclass('public.members') is null
    or to_regclass('public.members_parents') is null
    or to_regclass('public.members_groups') is null
    or to_regclass('public.training_session_members') is null
    or to_regclass('public.training_session_attendance') is null
    or to_regclass('public.payments') is null
    or to_regclass('public.attendance') is null
    or to_regclass('public.notifications') is null
    or to_regclass('public.parents') is null
    or to_regclass('public.groups') is null
  then
    return false;
  end if;

  if private.members_safe_reset_fk_delete_rule(
      'public.members_parents'::regclass, 'member_id', 'public.members'::regclass
    ) is distinct from 'c'
    or private.members_safe_reset_fk_delete_rule(
      'public.members_groups'::regclass, 'member_id', 'public.members'::regclass
    ) is distinct from 'c'
    or private.members_safe_reset_fk_delete_rule(
      'public.training_session_members'::regclass, 'member_id', 'public.members'::regclass
    ) is distinct from 'r'
    or private.members_safe_reset_fk_delete_rule(
      'public.payments'::regclass, 'member_id', 'public.members'::regclass
    ) is distinct from 'c'
    or private.members_safe_reset_fk_delete_rule(
      'public.attendance'::regclass, 'member_id', 'public.members'::regclass
    ) is distinct from 'c'
    or private.members_safe_reset_fk_delete_rule(
      'public.notifications'::regclass, 'member_id', 'public.members'::regclass
    ) is distinct from 'c'
  then
    return false;
  end if;

  if not exists (
    select 1
    from pg_constraint as c
    where c.contype = 'f'
      and c.conrelid = 'public.training_session_attendance'::regclass
      and c.confrelid = 'public.training_session_members'::regclass
      and c.confdeltype = 'r'
  ) then
    return false;
  end if;

  select count(*)
  into v_unexpected
  from pg_constraint as c
  join pg_class as rel on rel.oid = c.conrelid
  join pg_namespace as nsp on nsp.oid = rel.relnamespace
  where c.contype = 'f'
    and c.confrelid = 'public.members'::regclass
    and nsp.nspname = 'public'
    and rel.relname not in (
      'members_parents',
      'members_groups',
      'training_session_members',
      'payments',
      'attendance',
      'notifications'
    );

  if v_unexpected <> 0 then
    return false;
  end if;

  return true;
end;
$$;

revoke all on function private.members_safe_reset_constraints_ok() from public;

create or replace function private.members_safe_reset_plan(p_club_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_club_name text;
  v_total integer := 0;
  v_eligible integer := 0;
  v_deactivate integer := 0;
  v_retained integer := 0;
  v_blocked integer := 0;
  v_parent_links integer := 0;
  v_group_links integer := 0;
  v_roster_rows integer := 0;
  v_payment_rows integer := 0;
  v_fingerprint text;
begin
  select c.name
  into v_club_name
  from public.club as c
  where c.id = p_club_id;

  if v_club_name is null then
    return jsonb_build_object('ok', false, 'code', 'no_club');
  end if;

  with club_members as (
    select m.id, m.active
    from public.members as m
    where m.club_id = p_club_id
  ),
  flags as (
    select
      cm.id,
      cm.active,
      exists (
        select 1
        from public.training_session_members as r
        where r.member_id = cm.id
          and r.club_id = p_club_id
      ) as has_roster,
      exists (
        select 1 from public.payments as p where p.member_id = cm.id
      ) as has_payment,
      exists (
        select 1 from public.attendance as a where a.member_id = cm.id
      ) as has_legacy_attendance,
      exists (
        select 1 from public.notifications as n where n.member_id = cm.id
      ) as has_notification
    from club_members as cm
  ),
  classified as (
    select
      f.id,
      f.active,
      f.has_roster,
      (f.has_payment or f.has_legacy_attendance or f.has_notification) as has_other_block,
      (
        f.has_roster
        or f.has_payment
        or f.has_legacy_attendance
        or f.has_notification
      ) as protected
    from flags as f
  )
  select
    count(*)::integer,
    count(*) filter (where not protected)::integer,
    count(*) filter (where protected and active)::integer,
    count(*) filter (where protected)::integer,
    count(*) filter (where has_other_block)::integer,
    md5(
      coalesce(
        string_agg(
          id::text || ':' ||
          case when protected then 'P' else 'D' end || ':' ||
          case when active then '1' else '0' end || ':' ||
          case when has_roster then 'R' else '-' end || ':' ||
          case when has_other_block then 'B' else '-' end,
          ',' order by id
        ),
        ''
      )
    )
  into
    v_total,
    v_eligible,
    v_deactivate,
    v_retained,
    v_blocked,
    v_fingerprint
  from classified;

  select count(*)::integer
  into v_parent_links
  from public.members_parents as mp
  join public.members as m on m.id = mp.member_id
  where m.club_id = p_club_id
    and not exists (
      select 1
      from public.training_session_members as r
      where r.member_id = m.id
        and r.club_id = p_club_id
    )
    and not exists (select 1 from public.payments as p where p.member_id = m.id)
    and not exists (select 1 from public.attendance as a where a.member_id = m.id)
    and not exists (select 1 from public.notifications as n where n.member_id = m.id);

  select count(*)::integer
  into v_group_links
  from public.members_groups as mg
  join public.members as m on m.id = mg.member_id
  where m.club_id = p_club_id
    and not exists (
      select 1
      from public.training_session_members as r
      where r.member_id = m.id
        and r.club_id = p_club_id
    )
    and not exists (select 1 from public.payments as p where p.member_id = m.id)
    and not exists (select 1 from public.attendance as a where a.member_id = m.id)
    and not exists (select 1 from public.notifications as n where n.member_id = m.id);

  select count(*)::integer
  into v_roster_rows
  from public.training_session_members as r
  where r.club_id = p_club_id;

  select count(*)::integer
  into v_payment_rows
  from public.payments as p
  join public.members as m on m.id = p.member_id
  where m.club_id = p_club_id;

  return jsonb_build_object(
    'ok', true,
    'club_name', v_club_name,
    'total_members', v_total,
    'eligible_for_deletion', v_eligible,
    'requiring_deactivation', v_deactivate,
    'retained_protected', v_retained,
    'blocked_by_other_dependencies', v_blocked,
    'parent_relationships_affected', v_parent_links,
    'group_memberships_affected', v_group_links,
    'historical_training_relationships_preserved', v_roster_rows,
    'financial_records_requiring_protection', v_payment_rows,
    'fingerprint', md5(
      p_club_id::text || '|' ||
      v_total::text || '|' ||
      v_eligible::text || '|' ||
      v_deactivate::text || '|' ||
      v_retained::text || '|' ||
      v_blocked::text || '|' ||
      v_parent_links::text || '|' ||
      v_group_links::text || '|' ||
      v_roster_rows::text || '|' ||
      v_payment_rows::text || '|' ||
      coalesce(v_fingerprint, '')
    )
  );
end;
$$;

revoke all on function private.members_safe_reset_plan(uuid) from public;

create or replace function public.preflight_members_safe_reset()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_auth jsonb;
  v_club_id uuid;
  v_plan jsonb;
begin
  v_auth := private.members_safe_reset_authorize();
  if coalesce((v_auth ->> 'ok')::boolean, false) is not true then
    return v_auth;
  end if;

  v_club_id := (v_auth ->> 'club_id')::uuid;
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not private.members_safe_reset_constraints_ok() then
    return jsonb_build_object(
      'ok', false,
      'code', 'constraints_unverified',
      'message', 'Safe Reset is blocked because member dependency constraints could not be verified.'
    );
  end if;

  v_plan := private.members_safe_reset_plan(v_club_id);
  if coalesce((v_plan ->> 'ok')::boolean, false) is not true then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  return v_plan || jsonb_build_object(
    'writes_enabled', private.members_safe_reset_writes_enabled(),
    'constraints_verified', true
  );
end;
$$;

create or replace function public.execute_members_safe_reset(
  p_confirmation text,
  p_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_auth jsonb;
  v_club_id uuid;
  v_plan jsonb;
  v_deleted integer := 0;
  v_deactivated integer := 0;
  v_photo_paths jsonb := '[]'::jsonb;
  v_remaining_eligible integer := 0;
  v_protected_missing integer := 0;
begin
  v_auth := private.members_safe_reset_authorize();
  if coalesce((v_auth ->> 'ok')::boolean, false) is not true then
    return v_auth;
  end if;

  v_club_id := (v_auth ->> 'club_id')::uuid;
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not private.members_safe_reset_writes_enabled() then
    return jsonb_build_object(
      'ok', false,
      'code', 'writes_disabled',
      'message', 'Safe Reset writes are disabled.'
    );
  end if;

  if p_confirmation is distinct from 'RESET CLUB MEMBERS' then
    return jsonb_build_object(
      'ok', false,
      'code', 'confirmation_mismatch',
      'message', 'Type RESET CLUB MEMBERS to confirm.'
    );
  end if;

  if p_fingerprint is null or btrim(p_fingerprint) = '' then
    return jsonb_build_object(
      'ok', false,
      'code', 'stale_preflight',
      'message', 'Safe Reset requires a fresh server preflight.'
    );
  end if;

  if not private.members_safe_reset_constraints_ok() then
    return jsonb_build_object(
      'ok', false,
      'code', 'constraints_unverified',
      'message', 'Safe Reset is blocked because member dependency constraints could not be verified.'
    );
  end if;

  if not pg_try_advisory_xact_lock(
    hashtext('members_safe_reset'),
    hashtext(v_club_id::text)
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'reset_in_progress',
      'message', 'A Safe Reset is already running for this club.'
    );
  end if;

  -- Block concurrent member inserts, updates, and deletes for this reset.
  -- Row locks alone do not stop a new member from being committed mid-reset.
  lock table public.members in share row exclusive mode;

  perform 1
  from public.members as m
  where m.club_id = v_club_id
  for update;

  v_plan := private.members_safe_reset_plan(v_club_id);
  if coalesce((v_plan ->> 'ok')::boolean, false) is not true then
    raise exception 'Safe Reset club plan failed';
  end if;

  if (v_plan ->> 'fingerprint') is distinct from p_fingerprint then
    return jsonb_build_object(
      'ok', false,
      'code', 'stale_preflight',
      'message', 'Member data changed after the preflight. Review the latest counts and try again.'
    );
  end if;

  -- Revalidate OWNER authorization and the write gate immediately before writes.
  v_auth := private.members_safe_reset_authorize();
  if coalesce((v_auth ->> 'ok')::boolean, false) is not true then
    return v_auth;
  end if;

  if (v_auth ->> 'club_id')::uuid is distinct from v_club_id then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  if not private.members_safe_reset_writes_enabled() then
    return jsonb_build_object(
      'ok', false,
      'code', 'writes_disabled',
      'message', 'Safe Reset writes are disabled.'
    );
  end if;

  select coalesce(jsonb_agg(m.photo_path), '[]'::jsonb)
  into v_photo_paths
  from public.members as m
  where m.club_id = v_club_id
    and m.photo_path is not null
    and not exists (
      select 1
      from public.training_session_members as r
      where r.member_id = m.id
        and r.club_id = v_club_id
    )
    and not exists (select 1 from public.payments as p where p.member_id = m.id)
    and not exists (select 1 from public.attendance as a where a.member_id = m.id)
    and not exists (select 1 from public.notifications as n where n.member_id = m.id);

  update public.members as m
  set active = false
  where m.club_id = v_club_id
    and m.active
    and (
      exists (
        select 1
        from public.training_session_members as r
        where r.member_id = m.id
          and r.club_id = v_club_id
      )
      or exists (select 1 from public.payments as p where p.member_id = m.id)
      or exists (select 1 from public.attendance as a where a.member_id = m.id)
      or exists (select 1 from public.notifications as n where n.member_id = m.id)
    );

  get diagnostics v_deactivated = row_count;

  if v_deactivated <> coalesce((v_plan ->> 'requiring_deactivation')::integer, -1) then
    raise exception 'Safe Reset deactivation count mismatch';
  end if;

  delete from public.members as m
  where m.club_id = v_club_id
    and not exists (
      select 1
      from public.training_session_members as r
      where r.member_id = m.id
        and r.club_id = v_club_id
    )
    and not exists (select 1 from public.payments as p where p.member_id = m.id)
    and not exists (select 1 from public.attendance as a where a.member_id = m.id)
    and not exists (select 1 from public.notifications as n where n.member_id = m.id);

  get diagnostics v_deleted = row_count;

  if v_deleted <> coalesce((v_plan ->> 'eligible_for_deletion')::integer, -1) then
    raise exception 'Safe Reset deletion count mismatch';
  end if;

  select count(*)::integer
  into v_remaining_eligible
  from public.members as m
  where m.club_id = v_club_id
    and not exists (
      select 1
      from public.training_session_members as r
      where r.member_id = m.id
        and r.club_id = v_club_id
    )
    and not exists (select 1 from public.payments as p where p.member_id = m.id)
    and not exists (select 1 from public.attendance as a where a.member_id = m.id)
    and not exists (select 1 from public.notifications as n where n.member_id = m.id);

  if v_remaining_eligible <> 0 then
    raise exception 'Safe Reset left eligible members in place';
  end if;

  select count(*)::integer
  into v_protected_missing
  from public.members as m
  where m.club_id = v_club_id
    and m.active;

  if v_protected_missing <> 0 then
    raise exception 'Safe Reset left a protected member active';
  end if;

  return jsonb_build_object(
    'ok', true,
    'code', 'reset_complete',
    'message', 'Club members reset completed.',
    'deleted_count', v_deleted,
    'deactivated_count', v_deactivated,
    'retained_protected_count', coalesce((v_plan ->> 'retained_protected')::integer, 0),
    'photo_paths', v_photo_paths,
    'club_name', v_plan ->> 'club_name'
  );
end;
$$;

revoke all on function public.preflight_members_safe_reset() from public;
revoke all on function public.preflight_members_safe_reset() from anon;
grant execute on function public.preflight_members_safe_reset() to authenticated;
grant execute on function public.preflight_members_safe_reset() to service_role;

revoke all on function public.execute_members_safe_reset(text, text) from public;
revoke all on function public.execute_members_safe_reset(text, text) from anon;
grant execute on function public.execute_members_safe_reset(text, text) to authenticated;
grant execute on function public.execute_members_safe_reset(text, text) to service_role;

comment on function public.preflight_members_safe_reset() is
  'Owner-only Safe Reset preflight. Club id is resolved from the authenticated profile.';

comment on function public.execute_members_safe_reset(text, text) is
  'Owner-only atomic Safe Reset. Deletes eligible club members and deactivates protected members.';

commit;
