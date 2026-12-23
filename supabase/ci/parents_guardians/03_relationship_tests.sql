-- Synthetic relationship tests. Database guarantees only.
-- Rejection tests require the expected error text. Other errors fail the test.

do $$
declare
  club_a uuid := '22222222-2222-2222-2222-222222222201';
  club_b uuid := '22222222-2222-2222-2222-222222222202';
  child_a bigint;
  child_a2 bigint;
  child_b bigint;
  parent_one bigint;
  parent_two bigint;
  parent_three bigint;
  parent_b bigint;
  link_count integer;
  parent_count integer;
  denied boolean;
  err_msg text;
  err_state text;
begin
  select id into child_a from public.members
  where club_id = club_a and first_name = 'Ana' and last_name = 'Alpha';
  select id into child_a2 from public.members
  where club_id = club_a and first_name = 'Ivo' and last_name = 'Alpha';
  select id into child_b from public.members
  where club_id = club_b and first_name = 'Maja' and last_name = 'Beta';

  if child_a is null or child_a2 is null or child_b is null then
    raise exception 'RELATIONSHIP_FAIL: synthetic members missing';
  end if;

  parent_one := public.create_parent_contact_and_link(
    club_a, child_a, 'Mira', 'Alpha', 'mira.alpha@ci.abasa.test', '0911111111', 'mother'
  );
  parent_two := public.create_parent_contact_and_link(
    club_a, child_a, 'Petar', 'Alpha', 'petar.alpha@ci.abasa.test', '+385911111112', 'father'
  );

  select count(*) into link_count
  from public.members_parents
  where member_id = child_a;
  if link_count <> 2 then
    raise exception 'RELATIONSHIP_FAIL: child does not have two parents';
  end if;

  denied := false;
  err_msg := null;
  err_state := null;
  begin
    parent_three := public.create_parent_contact_and_link(
      club_a, child_a, 'Treci', 'Alpha', 'treci.alpha@ci.abasa.test', null, 'guardian'
    );
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
  end;
  if not denied then
    raise exception 'RELATIONSHIP_FAIL: third active parent was allowed';
  end if;
  if err_msg is distinct from 'parent link limit reached' or err_state is distinct from '23514' then
    raise exception 'RELATIONSHIP_FAIL: unexpected third-parent error % / %', err_state, err_msg;
  end if;
  if exists (
    select 1 from public.parents
    where club_id = club_a and email = 'treci.alpha@ci.abasa.test'
  ) then
    raise exception 'RELATIONSHIP_FAIL: rejected third parent left an orphan contact';
  end if;

  -- child_a already has two parents. Re-inserting an existing pair must reach
  -- the primary key, not the parent-limit trigger.
  denied := false;
  err_msg := null;
  err_state := null;
  begin
    insert into public.members_parents (member_id, parent_id, relation)
    values (child_a, parent_one, 'mother');
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
  end;
  if not denied then
    raise exception 'RELATIONSHIP_FAIL: duplicate relationship was allowed at the parent limit';
  end if;
  if err_state is distinct from '23505'
     or err_msg not like '%members_parents_pkey%' then
    raise exception 'RELATIONSHIP_FAIL: unexpected duplicate-at-limit error % / %', err_state, err_msg;
  end if;

  insert into public.members_parents (member_id, parent_id, relation)
  values (child_a2, parent_one, 'mother');

  select count(*) into link_count
  from public.members_parents
  where parent_id = parent_one;
  if link_count <> 2 then
    raise exception 'RELATIONSHIP_FAIL: one parent cannot link to multiple children';
  end if;

  -- child_a2 still has only one parent, so the duplicate check reaches the primary key.
  denied := false;
  err_msg := null;
  err_state := null;
  begin
    insert into public.members_parents (member_id, parent_id, relation)
    values (child_a2, parent_one, 'mother');
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
  end;
  if not denied then
    raise exception 'RELATIONSHIP_FAIL: duplicate relationship was allowed';
  end if;
  if err_state is distinct from '23505'
     or err_msg not like '%members_parents_pkey%' then
    raise exception 'RELATIONSHIP_FAIL: unexpected duplicate-relationship error % / %', err_state, err_msg;
  end if;

  delete from public.members_parents
  where member_id = child_a2 and parent_id = parent_one;

  select count(*) into parent_count
  from public.parents
  where id = parent_one;
  if parent_count <> 1 then
    raise exception 'RELATIONSHIP_FAIL: unlink deleted the parent profile';
  end if;

  parent_b := public.create_parent_contact_and_link(
    club_b, child_b, 'Beta', 'Parent', 'beta.parent@ci.abasa.test', null, 'guardian'
  );

  -- child_a2 was unlinked above, so the cross-club check is not masked by the parent limit.
  select count(*) into link_count
  from public.members_parents
  where member_id = child_a2;
  if link_count >= 2 then
    raise exception 'RELATIONSHIP_FAIL: cross-club child already reached the parent limit';
  end if;

  denied := false;
  err_msg := null;
  err_state := null;
  begin
    insert into public.members_parents (member_id, parent_id, relation)
    values (child_a2, parent_b, 'guardian');
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
  end;
  if not denied then
    raise exception 'RELATIONSHIP_FAIL: cross-club relationship was allowed';
  end if;
  if err_msg is distinct from 'cross-club parent link rejected' or err_state is distinct from '23514' then
    raise exception 'RELATIONSHIP_FAIL: unexpected cross-club relationship error % / %', err_state, err_msg;
  end if;

  denied := false;
  err_msg := null;
  err_state := null;
  begin
    perform public.create_parent_contact_and_link(
      club_b, child_a2, 'Cross', 'Club', 'cross.club@ci.abasa.test', null, 'other'
    );
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
  end;
  if not denied then
    raise exception 'RELATIONSHIP_FAIL: cross-club create-and-link was allowed';
  end if;
  if err_msg is distinct from 'cross-club parent link rejected' or err_state is distinct from '23514' then
    raise exception 'RELATIONSHIP_FAIL: unexpected cross-club create-and-link error % / %', err_state, err_msg;
  end if;

  update public.members_parents
  set relation = 'guardian'
  where member_id = child_a and parent_id = parent_one;

  if not exists (
    select 1
    from public.members_parents
    where member_id = child_a
      and parent_id = parent_one
      and relation = 'guardian'
  ) then
    raise exception 'RELATIONSHIP_FAIL: relation update was not allowed';
  end if;

  update public.members_parents
  set member_id = child_a, parent_id = parent_one
  where member_id = child_a and parent_id = parent_one;

  denied := false;
  err_msg := null;
  err_state := null;
  begin
    update public.members_parents
    set member_id = child_a2
    where member_id = child_a and parent_id = parent_one;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
  end;
  if not denied then
    raise exception 'RELATIONSHIP_FAIL: member_id update was allowed';
  end if;
  if err_msg is distinct from 'parent relationship keys cannot be changed'
     or err_state is distinct from '23514' then
    raise exception 'RELATIONSHIP_FAIL: unexpected member_id update error % / %', err_state, err_msg;
  end if;

  denied := false;
  err_msg := null;
  err_state := null;
  begin
    update public.members_parents
    set parent_id = parent_two
    where member_id = child_a and parent_id = parent_one;
  exception when others then
    get stacked diagnostics
      err_msg = MESSAGE_TEXT,
      err_state = RETURNED_SQLSTATE;
    denied := true;
  end;
  if not denied then
    raise exception 'RELATIONSHIP_FAIL: parent_id update was allowed';
  end if;
  if err_msg is distinct from 'parent relationship keys cannot be changed'
     or err_state is distinct from '23514' then
    raise exception 'RELATIONSHIP_FAIL: unexpected parent_id update error % / %', err_state, err_msg;
  end if;

  if not exists (
    select 1
    from public.members_parents
    where member_id = child_a
      and parent_id = parent_one
      and relation = 'guardian'
  ) then
    raise exception 'RELATIONSHIP_FAIL: rejected key update changed the original relationship';
  end if;

  raise notice 'RELATIONSHIP_OK';
end
$$;
