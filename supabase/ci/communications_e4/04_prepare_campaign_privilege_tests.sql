-- Isolated Prepare campaign privilege checks. Local database only.

create or replace function private.e4_prepare_as(p_actor uuid)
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
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  admin_a uuid := '22222222-2222-4222-8222-222222222222';
  coach_row uuid := 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  v_draft_id uuid := '2e3f98a5-deeb-4e70-99bd-10522705c9f9';
  result jsonb;
  v_campaign_id uuid;
  v_owner name;
  v_function_owner name;
  v_prosecdef boolean;
begin
  if has_table_privilege('authenticated', 'public.communication_campaigns', 'insert')
     or has_table_privilege('authenticated', 'public.communication_campaigns', 'update')
     or has_table_privilege('authenticated', 'public.communication_campaigns', 'delete')
     or has_table_privilege('anon', 'public.communication_campaigns', 'select') then
    raise exception 'authenticated must not write communication_campaigns';
  end if;

  if not has_table_privilege('authenticated', 'public.communication_campaigns', 'select') then
    raise exception 'authenticated must keep select on communication_campaigns';
  end if;

  if not has_function_privilege('authenticated', 'public.prepare_communication_campaign(uuid)', 'execute')
     or has_function_privilege('anon', 'public.prepare_communication_campaign(uuid)', 'execute') then
    raise exception 'prepare execute grant is wrong';
  end if;

  select p.prosecdef, pg_get_userbyid(p.proowner)
    into v_prosecdef, v_function_owner
  from pg_proc as p
  join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'prepare_communication_campaign';

  select pg_get_userbyid(c.relowner)
    into v_owner
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'communication_campaigns';

  if v_prosecdef is not true or v_function_owner is distinct from v_owner then
    raise exception 'prepare_communication_campaign must run as the campaigns table owner';
  end if;

  execute 'reset role';

  insert into public.club (id, name, sluzbeni_email)
  values (club_a, 'Club A', 'office-a@example.test');

  insert into public.profiles (id, club_id, role, is_owner, coach_access)
  values (admin_a, club_a, 'admin', false, false);

  insert into public.coaches (id, club_id, first_name, last_name, email, active)
  values (coach_row, club_a, 'Vesna', 'Coach', 'vesna@example.test', true);

  insert into public.communication_drafts (
    id, club_id, category, reply_mode, subject, html_body, text_body,
    recipient_selection, created_by, updated_by
  ) values (
    v_draft_id,
    club_a,
    'operational',
    'no_reply',
    'ABASA Communications E4D - Controlled Delivery Test',
    '<p>Test</p>',
    'Test',
    jsonb_build_object(
      'coachIds', jsonb_build_array(coach_row),
      'groupIds', '[]'::jsonb,
      'memberIds', '[]'::jsonb,
      'parentIds', '[]'::jsonb,
      'programIds', '[]'::jsonb,
      'includeLinkedGuardians', false
    ),
    admin_a,
    admin_a
  );

  perform private.e4_prepare_as(admin_a);

  begin
    insert into public.communication_campaigns (
      club_id, category, status, reply_mode, idempotency_key
    ) values (
      club_a, 'operational', 'draft', 'no_reply', 'direct-insert'
    );
    raise exception 'authenticated insert must fail';
  exception
    when insufficient_privilege then
      if sqlerrm is distinct from 'permission denied for table communication_campaigns' then
        raise exception 'unexpected insert error: %', sqlerrm;
      end if;
  end;

  begin
    perform 1 from public.communication_campaigns for update;
    raise exception 'authenticated lock must fail';
  exception
    when insufficient_privilege then
      if sqlerrm is distinct from 'permission denied for table communication_campaigns' then
        raise exception 'unexpected lock error: %', sqlerrm;
      end if;
  end;

  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'ok' is distinct from 'true' or result->>'status' is distinct from 'draft' then
    raise exception 'prepare must create a draft campaign, got %', result;
  end if;
  if result->>'queued' is distinct from 'false' or result->>'provider_called' is distinct from 'false' then
    raise exception 'prepare must not queue or call the provider';
  end if;

  v_campaign_id := (result->>'campaign_id')::uuid;

  execute 'reset role';

  if not exists (
    select 1
    from public.communication_campaigns as c
    where c.id = v_campaign_id
      and c.status = 'draft'
      and c.draft_id = v_draft_id
      and c.queued_at is null
  ) then
    raise exception 'draft campaign was not stored';
  end if;

  if not exists (
    select 1
    from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.coach_id = coach_row
      and r.source_kind = 'coach'
      and r.email_normalized = 'vesna@example.test'
      and r.skip_reason is null
  ) then
    raise exception 'coach recipient snapshot was not stored';
  end if;

  if exists (
    select 1 from public.communication_messages where campaign_id = v_campaign_id
  ) or exists (
    select 1 from public.communication_send_jobs where campaign_id = v_campaign_id
  ) then
    raise exception 'prepare created a message or queue job';
  end if;
end;
$$;
