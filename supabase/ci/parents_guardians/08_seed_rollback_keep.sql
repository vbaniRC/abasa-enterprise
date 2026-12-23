-- Synthetic rows that must survive guardians rollback.

insert into public.parents (club_id, first_name, last_name, email, phone)
select
  '22222222-2222-2222-2222-222222222201',
  'Keep',
  'Parent',
  'rollback.keep@ci.abasa.test',
  '0910000000'
where not exists (
  select 1 from public.parents where email = 'rollback.keep@ci.abasa.test'
);

insert into public.members_parents (member_id, parent_id, relation)
select m.id, p.id, 'guardian'
from public.members m
join public.parents p on p.email = 'rollback.keep@ci.abasa.test'
where m.first_name = 'Ana' and m.last_name = 'Alpha'
  and not exists (
    select 1
    from public.members_parents mp
    where mp.member_id = m.id and mp.parent_id = p.id
  );
