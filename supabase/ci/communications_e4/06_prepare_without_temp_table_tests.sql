-- Isolated Prepare checks after removing the session temporary table.
-- Local database only.

create or replace function private.e4_prepare_query_as(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_actor::text, ''), true);
  execute 'set local role authenticated';
end;
$$;

do $$
declare
  v_def text;
begin
  select pg_get_functiondef('public.prepare_communication_campaign(uuid)'::regprocedure)
    into v_def;

  if v_def like '%e3_candidates%'
     or v_def like '%temporary table%'
     or v_def like '%TEMPORARY TABLE%' then
    raise exception 'prepare still depends on a session temporary table';
  end if;

  if v_def not like '%prepare_candidate_rows%' then
    raise exception 'prepare must build candidates from a query';
  end if;

  if v_def not like '%private.require_communication_manager%'
     or v_def not like '%e3-draft-%'
     or v_def not like '%private.communication_classify_email%' then
    raise exception 'prepare lost a required security or idempotency check';
  end if;
end;
$$;

do $$
declare
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa06';
  club_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb06';
  owner_a uuid := '11111111-1111-4111-8111-111111111106';
  owner_b uuid := '66666666-6666-4666-8666-666666666606';
  coach_user uuid := '44444444-4444-4444-8444-444444444406';
  program_a uuid := '77777777-7777-4777-8777-777777777706';
  group_a uuid := '99999999-9999-4999-8999-999999999906';
  coach_row uuid := 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbb206';
  member_ana bigint;
  member_boris bigint;
  member_missing bigint;
  member_invalid bigint;
  member_group bigint;
  member_other bigint;
  parent_shared bigint;
  parent_ok bigint;
  v_draft_id uuid;
  result jsonb;
  v_campaign_id uuid;
  v_campaign_again uuid;
  messages_before integer;
  jobs_before integer;
  first_snapshot jsonb;
  second_snapshot jsonb;
begin
  execute 'reset role';

  insert into public.club (id, name, sluzbeni_email) values
    (club_a, 'Club Query', 'office-query@example.test'),
    (club_b, 'Club Other', 'office-other@example.test');

  insert into public.profiles (id, club_id, role, is_owner, coach_access) values
    (owner_a, club_a, 'owner', true, false),
    (owner_b, club_b, 'owner', true, false),
    (coach_user, club_a, 'coach', false, true);

  insert into public.programs (id, club_id, name)
  values (program_a, club_a, 'Youth');
  insert into public.groups (id, club_id, program_id, name)
  values (group_a, club_a, program_a, 'U12');

  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Ana', 'Anic', 'Ana@Example.TEST', true)
  returning id into member_ana;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Boris', 'Boric', 'shared@example.test', true)
  returning id into member_boris;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Cvita', 'Cvic', null, true)
  returning id into member_missing;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Dina', 'Dinic', 'not-an-email', true)
  returning id into member_invalid;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_a, 'Eva', 'Evic', 'eva@example.test', true)
  returning id into member_group;
  insert into public.members (club_id, first_name, last_name, email, active)
  values (club_b, 'Other', 'Club', 'other@example.test', true)
  returning id into member_other;

  insert into public.members_groups (member_id, group_id)
  values (member_boris, group_a), (member_group, group_a);

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Shared', 'Parent', 'shared@example.test')
  returning id into parent_shared;
  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Ok', 'Parent', 'parent-ok@example.test')
  returning id into parent_ok;

  insert into public.members_parents (member_id, parent_id, relation) values
    (member_ana, parent_shared, 'mother'),
    (member_boris, parent_shared, 'mother'),
    (member_ana, parent_ok, 'father');

  insert into public.coaches (id, club_id, first_name, last_name, email, active)
  values (coach_row, club_a, 'Coach', 'One', 'coach-query@example.test', true);

  select count(*) into messages_before from public.communication_messages;
  select count(*) into jobs_before from public.communication_send_jobs;

  perform set_config('request.jwt.claim.sub', '', true);
  result := public.prepare_communication_campaign(gen_random_uuid());
  if result->>'code' is distinct from 'unauthenticated' then
    raise exception 'unauthenticated prepare must fail';
  end if;

  perform private.e4_prepare_query_as(coach_user);
  result := public.prepare_communication_campaign(gen_random_uuid());
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'coach prepare must fail';
  end if;

  perform private.e4_prepare_query_as(owner_a);
  perform public.save_communication_preference('ana@example.test', true, true, true);
  perform public.add_communication_suppression('coach-query@example.test', 'unsubscribe', 'marketing', null);

  result := public.create_communication_draft(
    'operational', 'no_reply', 'Hello club', '<p>Hello</p>', 'Hello', null
  );
  v_draft_id := (result->>'draft_id')::uuid;

  result := public.update_communication_compose(
    v_draft_id,
    'operational',
    'no_reply',
    'Hello club',
    '<p>Hello</p>',
    'Hello',
    true,
    jsonb_build_object('memberIds', jsonb_build_array(member_other))
  );
  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'code' is distinct from 'cross_club' then
    raise exception 'cross club prepare must fail, got %', result;
  end if;

  result := public.update_communication_compose(
    v_draft_id,
    'operational',
    'no_reply',
    'Hello club',
    '<p>Hello</p>',
    'Hello',
    true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(member_ana, member_boris, member_missing, member_invalid),
      'parentIds', jsonb_build_array(parent_shared, parent_ok),
      'coachIds', jsonb_build_array(coach_row),
      'groupIds', jsonb_build_array(group_a),
      'includeLinkedGuardians', true
    )
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'compose save failed: %', result;
  end if;

  execute 'reset role';
  create temporary table e3_candidates (
    source_kind text,
    display_name text,
    email_original text
  );
  insert into pg_temp.e3_candidates (source_kind, display_name, email_original)
  values ('poison', 'Poison', 'poison@example.test');

  create temporary table prepare_candidate_rows (
    source_kind text,
    display_name text,
    email_original text,
    member_id bigint,
    parent_id bigint,
    coach_id uuid,
    group_id uuid,
    program_id uuid,
    related_member_ids bigint[]
  );
  insert into pg_temp.prepare_candidate_rows (
    source_kind, display_name, email_original, related_member_ids
  ) values ('poison', 'Poison', 'poison@example.test', '{}'::bigint[]);

  create or replace function pg_temp.e4_prepare_temp_delete_fail()
  returns trigger
  language plpgsql
  as $trig$
  begin
    raise exception 'forced temporary-table delete failure'
      using errcode = '21000';
  end;
  $trig$;

  create trigger e3_candidates_delete_fail
    before delete on pg_temp.e3_candidates
    for each statement
    execute function pg_temp.e4_prepare_temp_delete_fail();

  perform private.e4_prepare_query_as(owner_a);
  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'ok' is distinct from 'true'
     or result->>'status' is distinct from 'draft'
     or result->>'queued' is distinct from 'false'
     or result->>'provider_called' is distinct from 'false' then
    raise exception 'prepare must succeed without using leftover temp tables, got %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;

  execute 'reset role';

  if exists (
    select 1 from public.communication_campaigns
    where id = v_campaign_id and (status is distinct from 'draft' or queued_at is not null)
  ) then
    raise exception 'campaign entered a delivery state';
  end if;
  if (select count(*) from public.communication_messages) <> messages_before then
    raise exception 'prepare created messages';
  end if;
  if (select count(*) from public.communication_send_jobs) <> jobs_before then
    raise exception 'prepare created queue jobs';
  end if;
  if exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'poison@example.test'
  ) then
    raise exception 'leftover temporary table leaked into recipients';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'eva@example.test'
      and r.source_kind = 'group'
      and r.skip_reason is null
  ) then
    raise exception 'group member was not selected';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id and r.skip_reason = 'missing_email'
  ) then
    raise exception 'missing email not classified';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id and r.skip_reason = 'invalid_email'
  ) then
    raise exception 'invalid email not classified';
  end if;
  if (
    select count(*) from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'shared@example.test'
      and r.skip_reason is null
  ) <> 1 then
    raise exception 'shared address was not deduplicated';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.parent_id = parent_shared
      and r.related_member_ids @> array[member_ana, member_boris]
  ) then
    raise exception 'explicit shared parent missed a linked member';
  end if;
  if not exists (
    select 1 from public.communication_campaigns as c
    where c.id = v_campaign_id
      and c.idempotency_key = 'e3-draft-' || v_draft_id::text
      and c.draft_id = v_draft_id
  ) then
    raise exception 'campaign idempotency key changed';
  end if;

  select jsonb_agg(row_to_json(snapshot) order by snapshot.email_normalized, snapshot.source_kind, snapshot.skip_reason, snapshot.display_name)
    into first_snapshot
  from (
    select
      r.email_original,
      r.email_normalized,
      r.display_name,
      r.source_kind,
      r.member_id,
      r.parent_id,
      r.coach_id,
      r.group_id,
      r.program_id,
      r.related_member_ids,
      r.skip_reason
    from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
  ) as snapshot;

  perform private.e4_prepare_query_as(owner_a);
  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'ok' is distinct from 'true' then
    raise exception 'repeated prepare failed: %', result;
  end if;
  v_campaign_again := (result->>'campaign_id')::uuid;
  execute 'reset role';

  if v_campaign_again is distinct from v_campaign_id then
    raise exception 'repeated prepare created a second campaign';
  end if;
  if (
    select count(*) from public.communication_campaigns as c
    where c.draft_id = v_draft_id
  ) <> 1 then
    raise exception 'repeated prepare left more than one campaign';
  end if;

  select jsonb_agg(row_to_json(snapshot) order by snapshot.email_normalized, snapshot.source_kind, snapshot.skip_reason, snapshot.display_name)
    into second_snapshot
  from (
    select
      r.email_original,
      r.email_normalized,
      r.display_name,
      r.source_kind,
      r.member_id,
      r.parent_id,
      r.coach_id,
      r.group_id,
      r.program_id,
      r.related_member_ids,
      r.skip_reason
    from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
  ) as snapshot;

  if first_snapshot is distinct from second_snapshot then
    raise exception 'repeated prepare changed recipient rows';
  end if;

  perform private.e4_prepare_query_as(owner_b);
  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'code' is distinct from 'not_found' then
    raise exception 'other club must not prepare foreign draft';
  end if;

  perform private.e4_prepare_query_as(owner_a);
  result := public.update_communication_compose(
    v_draft_id, 'marketing', 'no_reply', 'Hello club', '<p>Hello</p>', 'Hello', true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(member_ana, member_boris),
      'coachIds', jsonb_build_array(coach_row),
      'includeLinkedGuardians', false
    )
  );
  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'ok' is distinct from 'true' then
    raise exception 'marketing prepare failed: %', result;
  end if;
  execute 'reset role';
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'ana@example.test'
      and r.skip_reason is null
  ) then
    raise exception 'marketing consent recipient missing';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.email_normalized = 'shared@example.test'
      and r.skip_reason = 'preference'
  ) then
    raise exception 'marketing consent was not fail-closed';
  end if;
  if not exists (
    select 1 from public.communication_recipients as r
    where r.campaign_id = v_campaign_id and r.skip_reason = 'unsubscribed'
  ) then
    raise exception 'unsubscribe not classified';
  end if;

  perform set_config('e4.prepare_query_draft', v_draft_id::text, false);
  perform set_config('e4.prepare_query_owner', owner_a::text, false);
end;
$$;

begin;
select set_config('request.jwt.claim.sub', current_setting('e4.prepare_query_owner'), true);
set local role authenticated;
select public.update_communication_compose(
  current_setting('e4.prepare_query_draft')::uuid,
  'operational',
  'no_reply',
  'Rollback subject',
  '<p>Hello</p>',
  'Hello',
  true,
  jsonb_build_object(
    'memberIds', '[]'::jsonb,
    'coachIds', '[]'::jsonb,
    'includeLinkedGuardians', false
  )
);
select public.prepare_communication_campaign(current_setting('e4.prepare_query_draft')::uuid);
reset role;
do $$
begin
  if not exists (
    select 1
    from public.communication_campaigns as c
    join public.communication_drafts as d on d.id = c.draft_id
    where d.id = current_setting('e4.prepare_query_draft')::uuid
      and d.subject = 'Rollback subject'
  ) then
    raise exception 'rollback fixture prepare did not write inside the transaction';
  end if;
end;
$$;
rollback;

do $$
begin
  if exists (
    select 1
    from public.communication_drafts as d
    where d.id = current_setting('e4.prepare_query_draft')::uuid
      and d.subject = 'Rollback subject'
  ) then
    raise exception 'rolled back prepare left the draft change';
  end if;
  if (
    select d.subject
    from public.communication_drafts as d
    where d.id = current_setting('e4.prepare_query_draft')::uuid
  ) is distinct from 'Hello club' then
    raise exception 'rollback did not restore the previous draft';
  end if;
  if not exists (
    select 1
    from public.communication_recipients as r
    join public.communication_campaigns as c on c.id = r.campaign_id
    where c.draft_id = current_setting('e4.prepare_query_draft')::uuid
      and r.skip_reason = 'unsubscribed'
  ) then
    raise exception 'rollback removed the previously committed recipients';
  end if;
end;
$$;
