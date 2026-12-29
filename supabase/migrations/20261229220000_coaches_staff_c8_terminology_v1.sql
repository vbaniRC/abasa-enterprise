-- Coaches & Staff 2.0 / C8: Configurable Organization Terminology
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Presentation setting only. Does not rename the COACH role, coaches tables,
-- foreign keys, RPCs, RLS helpers, identity mappings, attendance, work hours,
-- compensation, assignments, substitutions, licenses, or availability.
--
-- Storage:
--   public.club_organization_settings.coach_terminology
--   Stable keys only: coach, leader, instructor, mentor, teacher, trainer.
--   Missing row means coach. Existing clubs keep Coach until a manager saves.
--
-- Authorization:
--   Club identity comes from the authenticated profile.
--   Club members may read their own club setting.
--   Only managers may save. Client-provided club IDs are not accepted.
--
-- Rollback considerations:
--   1. Drop save_club_coach_terminology and get_club_coach_terminology.
--   2. Drop public.club_organization_settings.
--   3. Existing coaches, assignments, attendance, substitutions, work records,
--      compensation, licenses, availability, and membership payments stay intact.

begin;

create schema if not exists private;

create table if not exists public.club_organization_settings (
  club_id uuid primary key references public.club(id) on delete restrict,
  coach_terminology text not null default 'coach',
  updated_by uuid null references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint club_organization_settings_coach_terminology_check
    check (
      coach_terminology in (
        'coach',
        'leader',
        'instructor',
        'mentor',
        'teacher',
        'trainer'
      )
    )
);

comment on table public.club_organization_settings is
  'Club-scoped organization presentation settings. coach_terminology stores a stable key, not a translated label.';

comment on column public.club_organization_settings.coach_terminology is
  'Stable terminology key for the existing Coach concept. Default coach.';

alter table public.club_organization_settings enable row level security;

revoke all on table public.club_organization_settings from public, anon, authenticated;
grant select on table public.club_organization_settings to authenticated;
grant all on table public.club_organization_settings to service_role;

drop policy if exists club_organization_settings_select_own_club
  on public.club_organization_settings;
create policy club_organization_settings_select_own_club
on public.club_organization_settings
for select
to authenticated
using (
  club_id = (select private.current_profile_club_id())
);

create or replace function public.get_club_coach_terminology()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_value text;
begin
  if v_uid is null then
    return 'coach';
  end if;

  v_club := (select private.current_profile_club_id());
  if v_club is null then
    return 'coach';
  end if;

  select s.coach_terminology
    into v_value
  from public.club_organization_settings as s
  where s.club_id = v_club;

  if v_value in ('coach', 'leader', 'instructor', 'mentor', 'teacher', 'trainer') then
    return v_value;
  end if;

  return 'coach';
end;
$$;

create or replace function public.save_club_coach_terminology(
  p_terminology text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_club uuid;
  v_value text := lower(btrim(coalesce(p_terminology, '')));
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated');
  end if;

  if not coalesce((select private.can_manage_club()), false) then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;

  v_club := (select private.current_profile_club_id());
  if v_club is null then
    return jsonb_build_object('ok', false, 'code', 'no_club');
  end if;

  if v_value not in ('coach', 'leader', 'instructor', 'mentor', 'teacher', 'trainer') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  insert into public.club_organization_settings (
    club_id,
    coach_terminology,
    updated_by,
    updated_at
  ) values (
    v_club,
    v_value,
    v_uid,
    now()
  )
  on conflict (club_id) do update
    set coach_terminology = excluded.coach_terminology,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;

  return jsonb_build_object(
    'ok', true,
    'coach_terminology', v_value
  );
end;
$$;

revoke all on function public.get_club_coach_terminology() from public, anon;
grant execute on function public.get_club_coach_terminology() to authenticated;
grant execute on function public.get_club_coach_terminology() to service_role;

revoke all on function public.save_club_coach_terminology(text) from public, anon;
grant execute on function public.save_club_coach_terminology(text) to authenticated;
grant execute on function public.save_club_coach_terminology(text) to service_role;

commit;
