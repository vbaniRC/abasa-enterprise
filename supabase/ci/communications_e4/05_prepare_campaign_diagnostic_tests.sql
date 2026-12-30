-- Isolated Prepare campaign save, rollback, and delivery checks. Local database only.

create or replace function private.e4_prepare_diag_as(p_actor uuid)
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
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa05';
  admin_a uuid := '22222222-2222-4222-8222-222222222205';
  coach_row uuid := 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbb205';
  v_draft_id uuid;
  result jsonb;
  v_campaign_id uuid;
begin
  execute 'reset role';

  insert into public.club (id, name, sluzbeni_email)
  values (club_a, 'Club Diagnostic', 'office-diag@example.test');

  insert into public.profiles (id, club_id, role, is_owner, coach_access)
  values (admin_a, club_a, 'admin', false, false);

  insert into public.coaches (id, club_id, first_name, last_name, email, active)
  values (coach_row, club_a, 'Vesna', 'Coach', 'vesna-diag@example.test', true);

  perform private.e4_prepare_diag_as(admin_a);

  result := public.create_communication_draft(
    'operational',
    'no_reply',
    'ABASA Communications E4D - Controlled Delivery Test',
    '<p>Test</p>',
    'Test',
    null
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'draft create failed: %', result;
  end if;
  v_draft_id := (result->>'draft_id')::uuid;

  result := public.update_communication_compose(
    v_draft_id,
    'operational',
    'no_reply',
    'ABASA Communications E4D - Controlled Delivery Test',
    '<p>Test</p>',
    'Test',
    true,
    jsonb_build_object(
      'coachIds', jsonb_build_array(coach_row),
      'groupIds', '[]'::jsonb,
      'memberIds', '[]'::jsonb,
      'parentIds', '[]'::jsonb,
      'programIds', '[]'::jsonb,
      'includeLinkedGuardians', false
    )
  );
  if result->>'ok' is distinct from 'true' then
    raise exception 'draft save failed: %', result;
  end if;

  execute 'reset role';

  alter table public.communication_recipients
    add constraint communication_recipients_diag_fail
    check (email_normalized is distinct from 'vesna-diag@example.test');

  perform private.e4_prepare_diag_as(admin_a);
  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'ok' is distinct from 'false'
     or result->>'code' is distinct from 'save_failed'
     or result->'diagnostic'->>'sqlstate' is distinct from '23514' then
    raise exception 'prepare must return a sanitized check diagnostic, got %', result;
  end if;
  if result::text like '%vesna-diag@example.test%' then
    raise exception 'prepare diagnostic leaked a recipient email';
  end if;
  execute 'reset role';

  if exists (
    select 1 from public.communication_campaigns as c where c.draft_id = v_draft_id
  ) or exists (
    select 1
    from public.communication_recipients as r
    join public.communication_campaigns as c on c.id = r.campaign_id
    where c.draft_id = v_draft_id
  ) then
    raise exception 'failed prepare left a campaign or recipient';
  end if;

  alter table public.communication_recipients
    drop constraint communication_recipients_diag_fail;

  create or replace function private.communication_classify_email(
    p_club uuid,
    p_category text,
    p_email text
  )
  returns text
  language plpgsql
  stable
  set search_path = ''
  as $classify$
  declare
    v_forced integer;
  begin
    v_forced := (
      select value
      from (values (1), (2)) as forced(value)
    );
    return null;
  end;
  $classify$;

  perform private.e4_prepare_diag_as(admin_a);
  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'ok' is distinct from 'false'
     or result->'diagnostic'->>'sqlstate' is distinct from '21000' then
    raise exception 'prepare must return SQLSTATE 21000 diagnostic, got %', result;
  end if;
  if result::text like '%vesna-diag@example.test%'
     or result::text like '%more than one row%' then
    raise exception 'prepare 21000 diagnostic leaked raw exception text';
  end if;
  if not exists (
    select 1
    from jsonb_array_elements(coalesce(result->'diagnostic'->'frames', '[]'::jsonb)) as frame
    where frame->>'function' in (
      'private.communication_classify_email',
      'public.prepare_communication_campaign'
    )
  ) then
    raise exception 'prepare 21000 diagnostic missed the failing function, got %', result;
  end if;
  execute 'reset role';

  if exists (
    select 1 from public.communication_campaigns as c where c.draft_id = v_draft_id
  ) then
    raise exception '21000 prepare left a campaign';
  end if;

  create or replace function private.communication_classify_email(
    p_club uuid,
    p_category text,
    p_email text
  )
  returns text
  language plpgsql
  stable
  set search_path = ''
  as $classify$
  declare
    v_email text := private.normalize_communication_email(p_email);
    v_pref public.communication_preferences%rowtype;
  begin
    if v_email is null then
      return 'missing_email';
    end if;

    if not private.is_valid_communication_email(p_email) then
      return 'invalid_email';
    end if;

    if exists (
      select 1
      from public.communication_suppressions as s
      where s.club_id = p_club
        and s.email_normalized = v_email
        and s.reason = 'unsubscribe'
        and (s.category is null or s.category = p_category)
    ) then
      return 'unsubscribed';
    end if;

    if exists (
      select 1
      from public.communication_suppressions as s
      where s.club_id = p_club
        and s.email_normalized = v_email
        and (s.category is null or s.category = p_category)
    ) then
      return 'suppressed';
    end if;

    select *
      into v_pref
    from public.communication_preferences as p
    where p.club_id = p_club
      and p.email_normalized = v_email;

    if p_category = 'marketing' then
      if v_pref.id is null or v_pref.marketing_allowed is not true then
        return 'preference';
      end if;
    elsif p_category = 'financial' then
      if v_pref.id is not null and v_pref.financial_allowed is not true then
        return 'preference';
      end if;
    elsif v_pref.id is not null and v_pref.operational_allowed is not true then
      return 'preference';
    end if;

    return null;
  end;
  $classify$;

  perform private.e4_prepare_diag_as(admin_a);
  result := public.prepare_communication_campaign(v_draft_id);
  if result->>'ok' is distinct from 'true' or result->>'status' is distinct from 'draft' then
    raise exception 'prepare must succeed after rollback, got %', result;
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
  ) then
    raise exception 'draft campaign was not stored';
  end if;

  if not exists (
    select 1
    from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.coach_id = coach_row
      and r.skip_reason is null
  ) then
    raise exception 'coach recipient snapshot was not stored';
  end if;

  if exists (
    select 1 from public.communication_messages as m where m.campaign_id = v_campaign_id
  ) or exists (
    select 1 from public.communication_send_jobs as j where j.campaign_id = v_campaign_id
  ) then
    raise exception 'prepare created a message or queue job';
  end if;
end;
$$;
