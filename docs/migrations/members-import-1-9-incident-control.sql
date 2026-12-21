-- =============================================================================
-- Members Import 1.9 — incident control for the emergency stop
-- DO NOT APPLY to production until the owner approves this exact file.
-- =============================================================================
-- File: docs/migrations/members-import-1-9-incident-control.sql
-- Not under supabase/migrations/. CI, merge, and Vercel do not execute it.
-- Apply only after public.import_members_batch is the 1.9 manager function.
--
-- This file is one transaction. It does not change emergency_stop,
-- writes_enabled, club grants, members, or ledger rows.
-- It does not enroll an operator. An empty operator table means nobody,
-- including a club manager, can change the stop.
--
-- Routine imports stay authorized by the signed-in club manager.
-- The stop remains an incident control. Clearing it is a later, separate
-- call by an enrolled operator, not part of this file.
-- =============================================================================

begin;

do $pre$
declare
  v_enrolled bigint := 0;
begin
  if to_regprocedure('public.import_members_batch(uuid,jsonb,text)') is null then
    raise exception 'STOP: public.import_members_batch(uuid, jsonb, text) is not installed';
  end if;
  if to_regprocedure('private.member_import_emergency_stop()') is null then
    raise exception 'STOP: emergency stop helper is not installed';
  end if;
  if to_regprocedure('private.current_profile_id()') is null then
    raise exception 'STOP: private.current_profile_id() is not installed';
  end if;
  if (select s.writes_enabled from private.member_import_settings as s where s.id) is distinct from false then
    raise exception 'STOP: writes_enabled is not false';
  end if;
  if (select s.emergency_stop from private.member_import_settings as s where s.id) is distinct from true then
    raise exception 'STOP: emergency_stop is not true';
  end if;
  if to_regclass('private.member_import_incident_operators') is not null then
    execute 'select count(*) from private.member_import_incident_operators' into v_enrolled;
    if v_enrolled <> 0 then
      raise exception 'STOP: incident operators are already enrolled';
    end if;
  end if;
end
$pre$;

create table if not exists private.member_import_incident_operators (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  note text
);

create table if not exists private.member_import_incident_audit (
  id bigint generated always as identity primary key,
  profile_id uuid,
  stopped boolean not null,
  note text,
  created_at timestamptz not null default now()
);

revoke all on table private.member_import_incident_operators from public;
revoke all on table private.member_import_incident_operators from anon;
revoke all on table private.member_import_incident_operators from authenticated;
revoke all on table private.member_import_incident_operators from service_role;
revoke all on table private.member_import_incident_audit from public;
revoke all on table private.member_import_incident_audit from anon;
revoke all on table private.member_import_incident_audit from authenticated;
revoke all on table private.member_import_incident_audit from service_role;

alter table private.member_import_incident_operators enable row level security;
alter table private.member_import_incident_audit enable row level security;

create or replace function public.member_import_availability()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $availability$
declare
  v_uid uuid := auth.uid();
  v_emergency boolean := true;
  v_writes boolean := false;
begin
  if v_uid is null
     or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
  then
    return jsonb_build_object('available', false);
  end if;
  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object('available', false);
  end if;
  v_emergency := coalesce((select private.member_import_emergency_stop()), true);
  v_writes := coalesce((select private.member_import_writes_enabled()), false);
  return jsonb_build_object('available', (not v_emergency) and (not v_writes));
end;
$availability$;

create or replace function public.member_import_incident_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $incident_status$
declare
  v_uid uuid := auth.uid();
  v_profile uuid;
begin
  if v_uid is null
     or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
  then
    return jsonb_build_object('can_administer', false);
  end if;
  v_profile := (select private.current_profile_id());
  if v_profile is null
     or not exists (
       select 1
       from private.member_import_incident_operators as op
       where op.profile_id = v_profile
     )
  then
    return jsonb_build_object('can_administer', false);
  end if;
  return jsonb_build_object(
    'can_administer', true,
    'stopped', coalesce((select private.member_import_emergency_stop()), true),
    'legacy_blocked', coalesce((select private.member_import_writes_enabled()), false)
  );
end;
$incident_status$;

create or replace function public.member_import_set_emergency_stop(
  p_stopped boolean,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $set_stop$
declare
  v_uid uuid := auth.uid();
  v_profile uuid;
  v_note text := left(btrim(coalesce(p_note, '')), 200);
begin
  if v_uid is null
     or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
  then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'You cannot change import availability.'
    );
  end if;
  v_profile := (select private.current_profile_id());
  if p_stopped is null
     or v_profile is null
     or not exists (
       select 1
       from private.member_import_incident_operators as op
       where op.profile_id = v_profile
     )
  then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'You cannot change import availability.'
    );
  end if;
  if length(v_note) < 8 then
    return jsonb_build_object(
      'ok', false,
      'code', 'note_required',
      'message', 'Record a short reason before changing import availability.'
    );
  end if;

  update private.member_import_settings as s
  set
    emergency_stop = p_stopped,
    updated_at = now(),
    updated_note = v_note
  where s.id;

  insert into private.member_import_incident_audit (profile_id, stopped, note)
  values (v_profile, p_stopped, v_note);

  return jsonb_build_object('ok', true, 'stopped', p_stopped);
end;
$set_stop$;

create or replace function public.member_import_run_status(p_run_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $run_status$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_status text;
  v_result jsonb;
begin
  if v_uid is null
     or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
  then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  v_club := (select private.current_profile_club_id());
  if v_club is null or p_run_id is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select r.status, r.result
  into v_status, v_result
  from public.member_import_runs as r
  where r.club_id = v_club
    and r.run_id = p_run_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'code', coalesce(v_result->>'code', v_status),
    'status', v_status,
    'imported_count', coalesce((v_result->>'imported_count')::integer, 0),
    'message', coalesce(v_result->>'message', '')
  );
end;
$run_status$;

revoke all on function public.member_import_availability() from public;
revoke all on function public.member_import_availability() from anon;
revoke all on function public.member_import_availability() from service_role;
grant execute on function public.member_import_availability() to authenticated;

revoke all on function public.member_import_incident_status() from public;
revoke all on function public.member_import_incident_status() from anon;
revoke all on function public.member_import_incident_status() from service_role;
grant execute on function public.member_import_incident_status() to authenticated;

revoke all on function public.member_import_set_emergency_stop(boolean, text) from public;
revoke all on function public.member_import_set_emergency_stop(boolean, text) from anon;
revoke all on function public.member_import_set_emergency_stop(boolean, text) from service_role;
grant execute on function public.member_import_set_emergency_stop(boolean, text) to authenticated;

revoke all on function public.member_import_run_status(uuid) from public;
revoke all on function public.member_import_run_status(uuid) from anon;
revoke all on function public.member_import_run_status(uuid) from service_role;
grant execute on function public.member_import_run_status(uuid) to authenticated;

do $closed$
begin
  if (select s.writes_enabled from private.member_import_settings as s where s.id) is distinct from false then
    raise exception 'STOP: writes_enabled changed';
  end if;
  if (select s.emergency_stop from private.member_import_settings as s where s.id) is distinct from true then
    raise exception 'STOP: emergency_stop changed';
  end if;
  if (select count(*) from private.member_import_incident_operators) <> 0 then
    raise exception 'STOP: an operator was enrolled';
  end if;
  if (select count(*) from private.member_import_incident_audit) <> 0 then
    raise exception 'STOP: an incident audit row was written';
  end if;
end
$closed$;

commit;

-- Enrollment is a separate owner statement. This file does not run it.
-- insert into private.member_import_incident_operators (profile_id)
-- values ('00000000-0000-0000-0000-000000000000');
