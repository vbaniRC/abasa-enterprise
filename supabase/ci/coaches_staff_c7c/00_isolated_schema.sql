-- Isolated C7c availability overlay. Local disposable database only.
-- Apply after the C7a isolated schema and C7a migration.

alter table public.training_session_coaches
  add column if not exists assigned_by_profile_id uuid,
  add column if not exists assigned_at timestamptz;

alter table public.training_session_coaches
  alter column id set default gen_random_uuid();

alter table public.coaches
  add column if not exists active boolean not null default true;

create or replace function public.assign_training_session_coach(
  p_session_id uuid,
  p_profile_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club_id uuid;
  v_assignment_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated');
  end if;
  v_club_id := (select private.current_profile_club_id());
  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  insert into public.training_session_coaches (
    id, session_id, profile_id, club_id, assigned_by_profile_id, assigned_at
  ) values (
    gen_random_uuid(), p_session_id, p_profile_id, v_club_id, v_uid, now()
  ) returning id into v_assignment_id;
  return jsonb_build_object('ok', true, 'assignment_id', v_assignment_id);
end;
$$;
