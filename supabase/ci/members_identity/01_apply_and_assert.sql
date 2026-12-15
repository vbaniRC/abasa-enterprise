-- Isolated synthetic assertions for members identity extension.
-- Applied only against disposable local DBs by scripts/ci-members-identity-isolated.sh
-- Never point this at production.

\set ON_ERROR_STOP on

-- Expect migration already applied to public.members.

-- Cross-club same OIB / external_code allowed
insert into public.members (club_id, first_name, last_name, oib, external_code)
values
  ('11111111-1111-1111-1111-111111111111', 'Ana', 'A', '00000000001', 'X1'),
  ('22222222-2222-2222-2222-222222222222', 'Bob', 'B', '00000000001', 'X1');

-- Same club duplicate OIB must fail
do $$
begin
  begin
    insert into public.members (club_id, first_name, last_name, oib)
    values ('11111111-1111-1111-1111-111111111111', 'Dup', 'Oib', '00000000001');
    raise exception 'EXPECTED_UNIQUE_VIOLATION_OIB';
  exception
    when unique_violation then
      raise notice 'OK duplicate oib within club rejected';
  end;
end
$$;

-- Same club duplicate external_code must fail
do $$
begin
  begin
    insert into public.members (club_id, first_name, last_name, external_code)
    values ('11111111-1111-1111-1111-111111111111', 'Dup', 'Code', 'X1');
    raise exception 'EXPECTED_UNIQUE_VIOLATION_EXTERNAL_CODE';
  exception
    when unique_violation then
      raise notice 'OK duplicate external_code within club rejected';
  end;
end
$$;

-- Multiple blank / NULL identity values do not conflict
insert into public.members (club_id, first_name, last_name, oib, external_code)
values
  ('11111111-1111-1111-1111-111111111111', 'Null', 'One', null, null),
  ('11111111-1111-1111-1111-111111111111', 'Null', 'Two', null, null),
  ('11111111-1111-1111-1111-111111111111', 'Blank', 'One', '', ''),
  ('11111111-1111-1111-1111-111111111111', 'Blank', 'Two', '', '');

-- Leading-zero OIB stored as text
insert into public.members (club_id, first_name, last_name, oib)
values ('11111111-1111-1111-1111-111111111111', 'Zero', 'Pad', '00000000003');

do $$
declare
  v text;
begin
  select oib into v
  from public.members
  where first_name = 'Zero' and last_name = 'Pad'
  limit 1;
  if v is distinct from '00000000003' then
    raise exception 'LEADING_ZERO_LOST: %', v;
  end if;
  raise notice 'OK leading-zero oib preserved as text';
end
$$;
