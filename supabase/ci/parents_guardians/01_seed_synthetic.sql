-- Synthetic clubs already exist in the CI baseline.
-- This file adds synthetic members only. Never real club data.

insert into public.members (club_id, first_name, last_name)
select '22222222-2222-2222-2222-222222222201', 'Ana', 'Alpha'
where not exists (
  select 1 from public.members
  where club_id = '22222222-2222-2222-2222-222222222201'
    and first_name = 'Ana' and last_name = 'Alpha'
);

insert into public.members (club_id, first_name, last_name)
select '22222222-2222-2222-2222-222222222201', 'Ivo', 'Alpha'
where not exists (
  select 1 from public.members
  where club_id = '22222222-2222-2222-2222-222222222201'
    and first_name = 'Ivo' and last_name = 'Alpha'
);

insert into public.members (club_id, first_name, last_name)
select '22222222-2222-2222-2222-222222222201', 'Luka', 'Alpha'
where not exists (
  select 1 from public.members
  where club_id = '22222222-2222-2222-2222-222222222201'
    and first_name = 'Luka' and last_name = 'Alpha'
);

insert into public.members (club_id, first_name, last_name)
select '22222222-2222-2222-2222-222222222202', 'Maja', 'Beta'
where not exists (
  select 1 from public.members
  where club_id = '22222222-2222-2222-2222-222222222202'
    and first_name = 'Maja' and last_name = 'Beta'
);
