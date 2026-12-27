-- Isolated OWNER delete-coach checks. Local disposable database only.

do $$
declare
  v_club uuid := '11111111-1111-4111-8111-111111111111';
  v_member bigint;
  v_eligible uuid;
  v_linked uuid;
  v_historical uuid;
begin
  insert into public.club (id, name) values (v_club, 'C2 Club')
  on conflict (id) do nothing;

  insert into public.members (club_id, first_name, last_name, email, active)
  values (v_club, 'Iva', 'Kovic', 'iva@example.com', true)
  returning id into v_member;

  insert into public.coaches (club_id, first_name, last_name, email)
  values (v_club, 'Eligible', 'Coach', 'eligible@example.com')
  returning id into v_eligible;

  insert into public.coaches (club_id, first_name, last_name, email, member_id)
  values (v_club, 'Linked', 'Coach', 'linked@example.com', v_member)
  returning id into v_linked;

  insert into public.coaches (club_id, first_name, last_name, email)
  values (v_club, 'History', 'Coach', 'history@example.com')
  returning id into v_historical;

  insert into public.attendance (coach_id) values (v_historical);

  delete from public.coaches where id = v_eligible;

  if exists (select 1 from public.coaches where id = v_eligible) then
    raise exception 'eligible coach was not deleted';
  end if;

  if not exists (select 1 from public.members where id = v_member) then
    raise exception 'member was deleted with a coach';
  end if;

  begin
    delete from public.coaches where id = v_historical;
    raise exception 'historical attendance did not block coach deletion';
  exception
    when foreign_key_violation then
      null;
  end;

  if not exists (select 1 from public.attendance where coach_id = v_historical) then
    raise exception 'attendance was deleted';
  end if;

  if not exists (select 1 from public.coaches where id = v_linked and member_id = v_member) then
    raise exception 'linked coach or member link was removed';
  end if;

  delete from public.coaches where id = v_eligible;
end
$$;
