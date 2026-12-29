-- Isolated Communications E2 template and draft checks. Local database only.

create or replace function private.e2_as(p_actor uuid)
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
  club_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  admin_a uuid := '22222222-2222-4222-8222-222222222222';
  owner_coach_a uuid := '33333333-3333-4333-8333-333333333333';
  coach_a uuid := '44444444-4444-4444-8444-444444444444';
  member_a uuid := '55555555-5555-4555-8555-555555555555';
  owner_b uuid := '66666666-6666-4666-8666-666666666666';
  result jsonb;
  template_a uuid;
  template_b uuid;
  draft_a uuid;
  seen integer;
  messages_before integer;
  events_before integer;
  stored_subject text;
  stored_branding boolean;
begin
  select count(*) into messages_before from public.communication_messages;
  select count(*) into events_before from public.communication_delivery_events;

  perform private.e2_as(owner_a);
  result := public.create_communication_template(
    'Welcome',
    'operational',
    'Hello {{club_name}}',
    '<p>Body</p>',
    'Body'
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner create template failed: %', result;
  end if;
  template_a := (result->>'template_id')::uuid;

  result := public.update_communication_template(
    template_a,
    'Welcome updated',
    'financial',
    'Updated subject',
    '<p>Updated</p>',
    'Updated',
    false
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner update template failed: %', result;
  end if;

  select subject, branding_enabled
    into stored_subject, stored_branding
  from public.communication_templates
  where id = template_a;
  if stored_subject <> 'Updated subject' or stored_branding is not false then
    raise exception 'template update did not persist';
  end if;

  result := public.create_communication_draft(
    'financial',
    'reply_enabled',
    'Updated subject',
    '<p>Updated</p>',
    'Updated',
    template_a
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'draft from template failed: %', result;
  end if;
  draft_a := (result->>'draft_id')::uuid;

  result := public.update_communication_template(
    template_a,
    'Welcome updated',
    'financial',
    'Template changed later',
    '<p>Later</p>',
    'Later',
    true
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'second template update failed: %', result;
  end if;

  select subject into stored_subject
  from public.communication_drafts
  where id = draft_a;
  if stored_subject <> 'Updated subject' then
    raise exception 'draft snapshot changed after template edit';
  end if;

  result := public.update_communication_draft(
    draft_a,
    'marketing',
    'Draft subject',
    '<p>Draft</p>',
    'Draft',
    true
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'draft update failed: %', result;
  end if;

  perform private.e2_as(owner_b);
  result := public.update_communication_template(
    template_a,
    'Hijack',
    'operational',
    'Nope',
    '<p>Nope</p>',
    'Nope',
    true
  );
  if result->>'code' <> 'not_found' then
    raise exception 'cross-tenant template update was not blocked: %', result;
  end if;

  result := public.delete_communication_draft(draft_a);
  if result->>'code' <> 'not_found' then
    raise exception 'cross-tenant draft delete was not blocked: %', result;
  end if;

  select count(*) into seen
  from public.communication_templates
  where id = template_a;
  if seen <> 0 then
    raise exception 'club B could read club A template';
  end if;

  result := public.create_communication_template(
    'Club B template',
    'operational',
    'B subject',
    '<p>B</p>',
    'B'
  );
  template_b := (result->>'template_id')::uuid;

  perform private.e2_as(coach_a);
  result := public.update_communication_template(
    template_a,
    'Coach edit',
    'operational',
    'Nope',
    '<p>Nope</p>',
    'Nope',
    true
  );
  if result->>'code' <> 'forbidden' then
    raise exception 'coach-only update was not forbidden: %', result;
  end if;

  perform private.e2_as(member_a);
  result := public.delete_communication_template(template_a);
  if result->>'code' <> 'forbidden' then
    raise exception 'member delete was not forbidden: %', result;
  end if;

  perform private.e2_as(admin_a);
  result := public.delete_communication_draft(draft_a);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'admin draft delete failed: %', result;
  end if;

  perform private.e2_as(owner_coach_a);
  result := public.delete_communication_template(template_a);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'owner coach template delete failed: %', result;
  end if;

  reset role;
  select count(*) into seen from public.communication_messages;
  if seen <> messages_before then
    raise exception 'E2 tests created messages';
  end if;

  select count(*) into seen from public.communication_delivery_events;
  if seen <> events_before then
    raise exception 'E2 tests created delivery events';
  end if;

  if template_b is null then
    raise exception 'club B template missing';
  end if;
end;
$$;
