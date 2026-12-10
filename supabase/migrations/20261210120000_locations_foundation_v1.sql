-- Locations Foundation v1
-- READ-REVIEW before applying in Supabase SQL Editor.
-- Additive only: does not rewrite existing Location rows (e.g. ARENA ZAGREB).
-- Does not change FK ON DELETE behaviour, RLS policies, or Storage.

alter table public.locations
  add column if not exists active boolean not null default true;

alter table public.locations
  add column if not exists recommended_max_athletes integer null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'locations_recommended_max_athletes_positive'
      and conrelid = 'public.locations'::regclass
  ) then
    alter table public.locations
      add constraint locations_recommended_max_athletes_positive
      check (
        recommended_max_athletes is null
        or recommended_max_athletes > 0
      );
  end if;
end $$;

comment on column public.locations.active is
  'Soft-active flag. Deactivated Locations remain for historical Schedule references.';

comment on column public.locations.recommended_max_athletes is
  'Advisory recommended maximum athletes at this venue. Never a hard Schedule booking limit. Future Schedules UX may warn when peak concurrent members_groups occupancy exceeds this value; save must never be blocked.';
