-- Attendance Foundation v1
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Training Session → Frozen Roster → Attendance marks (manager-only writes).
-- Does not modify legacy public.attendance.
-- Does not implement Coach assignment or Coach write access (PR2).
-- Does not backfill Attendance rows.

begin;

-- ---------------------------------------------------------------------------
-- Club-aware unique key on frozen roster (supports composite Attendance FK)
-- ---------------------------------------------------------------------------

create unique index if not exists idx_training_session_members_session_member_club
  on public.training_session_members (session_id, member_id, club_id);

-- ---------------------------------------------------------------------------
-- training_session_attendance
-- ---------------------------------------------------------------------------

create table if not exists public.training_session_attendance (
  session_id uuid not null,
  member_id bigint not null,
  club_id uuid not null,
  status text not null,
  recorded_by_profile_id uuid null,
  recorded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, member_id),
  constraint training_session_attendance_status_check
    check (status in ('present', 'absent', 'justified')),
  constraint training_session_attendance_club_fkey
    foreign key (club_id)
    references public.club (id)
    on delete restrict,
  constraint training_session_attendance_recorded_by_fkey
    foreign key (recorded_by_profile_id)
    references public.profiles (id)
    on delete set null,
  -- Roster membership + Club consistency in one composite FK:
  -- Attendance.club_id must match the frozen roster row's club_id.
  constraint training_session_attendance_roster_club_fkey
    foreign key (session_id, member_id, club_id)
    references public.training_session_members (session_id, member_id, club_id)
    on delete restrict
);

comment on table public.training_session_attendance is
  'Historical Attendance marks for frozen Session roster Members. Unmarked = no row. Manager writes via save_training_session_attendance RPC only in v1.';

comment on column public.training_session_attendance.status is
  'present | absent | justified. Unmarked is represented by absence of a row.';

comment on column public.training_session_attendance.recorded_by_profile_id is
  'Authenticated profile that last changed the mark. SET NULL on profile delete. Not legacy coaches.id.';

create index if not exists idx_training_session_attendance_club_session
  on public.training_session_attendance (club_id, session_id);

create index if not exists idx_training_session_attendance_member_id
  on public.training_session_attendance (member_id);

alter table public.training_session_attendance enable row level security;

-- Same-club SELECT only. Mutations via SECURITY DEFINER RPC (no direct write policies).
drop policy if exists "training_session_attendance_select_same_club"
  on public.training_session_attendance;

create policy "training_session_attendance_select_same_club"
on public.training_session_attendance
for select
to authenticated
using (
  club_id is not null
  and club_id = (select private.current_profile_club_id())
);

-- ---------------------------------------------------------------------------
-- can_record_attendance — manager-only in v1; structured for PR2 Coach OR-branch
-- ---------------------------------------------------------------------------

create or replace function private.can_record_attendance(p_session_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_club_id uuid;
  v_session_club_id uuid;
begin
  if auth.uid() is null then
    return false;
  end if;

  if p_session_id is null then
    return false;
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return false;
  end if;

  -- V1: managers only. PR2 may OR-in active Session Coach assignment here.
  if not coalesce((select private.can_manage_club()), false) then
    return false;
  end if;

  select ts.club_id
  into v_session_club_id
  from public.training_sessions as ts
  where ts.id = p_session_id;

  if v_session_club_id is null then
    return false;
  end if;

  if v_session_club_id is distinct from v_club_id then
    return false;
  end if;

  return true;
end;
$$;

comment on function private.can_record_attendance(uuid) is
  'V1: true when authenticated manager of the Session Club. PR2: extend with active assigned Coach branch. Does not grant Coach access yet.';

revoke all on function private.can_record_attendance(uuid) from public;
grant execute on function private.can_record_attendance(uuid) to authenticated;
grant execute on function private.can_record_attendance(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- save_training_session_attendance — atomic bulk upsert + clear
-- ---------------------------------------------------------------------------

create or replace function public.save_training_session_attendance(
  p_session_id uuid,
  p_marks jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_session_id uuid;
  v_session_club_id uuid;
  v_status text;
  v_prepared_at timestamptz;
  v_now timestamptz := now();
  v_item jsonb;
  v_member_id bigint;
  v_op text;
  v_seen bigint[] := array[]::bigint[];
  v_mark_member_ids bigint[] := array[]::bigint[];
  v_clear_member_ids bigint[] := array[]::bigint[];
  v_mark_statuses text[] := array[]::text[];
  v_idx int;
  v_roster_count int;
  v_present int;
  v_absent int;
  v_justified int;
  v_marked int;
begin
  if v_uid is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'unauthenticated',
      'message', 'You must be signed in to save attendance.'
    );
  end if;

  if p_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_session',
      'message', 'Invalid training session.'
    );
  end if;

  if p_marks is null or jsonb_typeof(p_marks) <> 'array' then
    return jsonb_build_object(
      'ok', false,
      'code', 'invalid_payload',
      'message', 'Attendance payload must be a JSON array.'
    );
  end if;

  if jsonb_array_length(p_marks) > 500 then
    return jsonb_build_object(
      'ok', false,
      'code', 'payload_too_large',
      'message', 'Attendance payload exceeds the maximum of 500 marks.'
    );
  end if;

  if not coalesce((select private.can_record_attendance(p_session_id)), false) then
    return jsonb_build_object(
      'ok', false,
      'code', 'forbidden',
      'message', 'You do not have permission to record attendance for this training session.'
    );
  end if;

  v_club_id := (select private.current_profile_club_id());
  if v_club_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'no_club',
      'message', 'Club not found.'
    );
  end if;

  select
    ts.id,
    ts.club_id,
    ts.status,
    ts.roster_prepared_at
  into
    v_session_id,
    v_session_club_id,
    v_status,
    v_prepared_at
  from public.training_sessions as ts
  where ts.id = p_session_id
    and ts.club_id = v_club_id
  for update;

  if v_session_id is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'message', 'Training session not found.'
    );
  end if;

  if v_status = 'cancelled' then
    return jsonb_build_object(
      'ok', false,
      'code', 'cancelled',
      'message', 'Attendance cannot be changed for a cancelled training session.'
    );
  end if;

  if v_prepared_at is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'roster_unprepared',
      'message', 'Prepare the training session roster before recording Attendance.'
    );
  end if;

  for v_item in
    select value
    from jsonb_array_elements(p_marks) as t(value)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'Each attendance mark must be an object.'
      );
    end if;

    if v_item ? 'club_id'
       or v_item ? 'coach_id'
       or v_item ? 'recorded_by_profile_id'
       or v_item ? 'recorded_at'
       or v_item ? 'updated_at'
       or v_item ? 'session_id' then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'Attendance payload contains disallowed fields.'
      );
    end if;

    if not (v_item ? 'member_id') or not (v_item ? 'status') then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'Each attendance mark requires member_id and status.'
      );
    end if;

    if jsonb_typeof(v_item -> 'member_id') <> 'number' then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'member_id must be a number.'
      );
    end if;

    v_member_id := (v_item ->> 'member_id')::bigint;
    if v_member_id is null or v_member_id <= 0 then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_payload',
        'message', 'member_id must be a positive integer.'
      );
    end if;

    if v_member_id = any (v_seen) then
      return jsonb_build_object(
        'ok', false,
        'code', 'duplicate_member',
        'message', 'Duplicate member_id in attendance payload.'
      );
    end if;
    v_seen := array_append(v_seen, v_member_id);

    if jsonb_typeof(v_item -> 'status') <> 'string' then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_status',
        'message', 'Attendance status must be a string.'
      );
    end if;

    v_op := v_item ->> 'status';
    if v_op not in ('present', 'absent', 'justified', 'clear') then
      return jsonb_build_object(
        'ok', false,
        'code', 'invalid_status',
        'message', 'Attendance status must be present, absent, justified, or clear.'
      );
    end if;

    if not exists (
      select 1
      from public.training_session_members as tsm
      where tsm.session_id = v_session_id
        and tsm.member_id = v_member_id
        and tsm.club_id = v_club_id
    ) then
      return jsonb_build_object(
        'ok', false,
        'code', 'not_on_roster',
        'message', 'Attendance can only be recorded for members on the frozen session roster.'
      );
    end if;

    if v_op = 'clear' then
      v_clear_member_ids := array_append(v_clear_member_ids, v_member_id);
    else
      v_mark_member_ids := array_append(v_mark_member_ids, v_member_id);
      v_mark_statuses := array_append(v_mark_statuses, v_op);
    end if;
  end loop;

  -- Upsert marked statuses. Unchanged status preserves recorder + timestamps.
  if coalesce(array_length(v_mark_member_ids, 1), 0) > 0 then
    for v_idx in 1 .. array_length(v_mark_member_ids, 1) loop
      insert into public.training_session_attendance as tsa (
        session_id,
        member_id,
        club_id,
        status,
        recorded_by_profile_id,
        recorded_at,
        updated_at
      )
      values (
        v_session_id,
        v_mark_member_ids[v_idx],
        v_club_id,
        v_mark_statuses[v_idx],
        v_uid,
        v_now,
        v_now
      )
      on conflict (session_id, member_id) do update
      set
        status = excluded.status,
        recorded_by_profile_id = excluded.recorded_by_profile_id,
        recorded_at = excluded.recorded_at,
        updated_at = excluded.updated_at
      where tsa.status is distinct from excluded.status;
    end loop;
  end if;

  if coalesce(array_length(v_clear_member_ids, 1), 0) > 0 then
    delete from public.training_session_attendance as tsa
    where tsa.session_id = v_session_id
      and tsa.club_id = v_club_id
      and tsa.member_id = any (v_clear_member_ids);
  end if;

  select count(*)::int
  into v_roster_count
  from public.training_session_members as tsm
  where tsm.session_id = v_session_id
    and tsm.club_id = v_club_id;

  select
    count(*) filter (where tsa.status = 'present')::int,
    count(*) filter (where tsa.status = 'absent')::int,
    count(*) filter (where tsa.status = 'justified')::int,
    count(*)::int
  into
    v_present,
    v_absent,
    v_justified,
    v_marked
  from public.training_session_attendance as tsa
  where tsa.session_id = v_session_id
    and tsa.club_id = v_club_id;

  return jsonb_build_object(
    'ok', true,
    'roster_count', v_roster_count,
    'present', coalesce(v_present, 0),
    'absent', coalesce(v_absent, 0),
    'justified', coalesce(v_justified, 0),
    'unmarked', greatest(v_roster_count - coalesce(v_marked, 0), 0)
  );
end;
$$;

comment on function public.save_training_session_attendance(uuid, jsonb) is
  'Atomically upserts/clears Attendance marks for a prepared scheduled Training Session. Manager-only in v1. Concurrency: locks Session FOR UPDATE; last writer wins per Member.';

revoke all on function public.save_training_session_attendance(uuid, jsonb) from public;
grant execute on function public.save_training_session_attendance(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Grants — narrow after any broad dump grants (migration path)
-- ---------------------------------------------------------------------------

revoke all on table public.training_session_attendance from anon;
revoke insert, update, delete, truncate on table public.training_session_attendance from authenticated;
grant select on table public.training_session_attendance to authenticated;
grant all on table public.training_session_attendance to service_role;

commit;
