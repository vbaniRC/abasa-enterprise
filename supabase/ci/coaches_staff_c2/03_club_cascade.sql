-- Isolated club-cascade check. Local disposable database only.
-- Location links and coach notifications must not block club deletion.

do $$
declare
  v_club uuid := '33333333-3333-4333-8333-333333333333';
  v_coach uuid;
begin
  insert into public.club (id, name) values (v_club, 'Cascade Club')
  on conflict (id) do nothing;

  insert into public.coaches (club_id, first_name, last_name, email)
  values (v_club, 'Cascade', 'Coach', 'cascade@example.com')
  returning id into v_coach;

  insert into public.coaches_locations (coach_id, location_id)
  values (v_coach, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

  insert into public.notifications (coach_id) values (v_coach);

  delete from public.club where id = v_club;

  if exists (select 1 from public.club where id = v_club) then
    raise exception 'club delete was blocked by coach location or notification links';
  end if;

  if exists (select 1 from public.coaches where id = v_coach) then
    raise exception 'club delete left the coach contact';
  end if;
end
$$;
