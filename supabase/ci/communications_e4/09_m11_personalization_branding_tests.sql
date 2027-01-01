-- Isolated M1.1 parent personalization and branding checks. Local database only.

do $$
declare
  club_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  club_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  owner_a uuid := '11111111-1111-4111-8111-111111111111';
  owner_b uuid := '66666666-6666-4666-8666-666666666666';
  v_member_id bigint;
  v_parent_one bigint;
  v_parent_two bigint;
  v_parent_b bigint;
  v_draft_id uuid;
  v_campaign_id uuid;
  result jsonb;
  html text;
  body_text text;
  recipient_count integer;
  parent_recipient_count integer;
begin
  insert into public.club (id, name, sluzbeni_email, logo_url) values
    (club_a, 'Club A', 'office-a@example.test', 'https://cdn.example.test/club-a.png'),
    (club_b, 'Club B', 'office-b@example.test', 'https://cdn.example.test/club-b.png');

  insert into public.profiles (id, club_id, role, is_owner, coach_access) values
    (owner_a, club_a, 'owner', true, false),
    (owner_b, club_b, 'owner', true, false);

  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Paola', 'Member', 'paola@example.test')
  returning id into v_member_id;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Robert', 'Parent', 'robert@example.test')
  returning id into v_parent_one;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Vesna', 'Parent', 'vesna@example.test')
  returning id into v_parent_two;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_b, 'Other', 'Club', 'other@example.test')
  returning id into v_parent_b;

  insert into public.members_parents (member_id, parent_id, relation) values
    (v_member_id, v_parent_one, 'father'),
    (v_member_id, v_parent_two, 'mother');

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.save_communication_sender_settings(
    'Club A', 'reply_enabled', 'office-a@example.test', true, true
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'sender settings must save: %', result;
  end if;

  update public.communication_platform_controls
    set sending_enabled = true,
        from_address = 'noreply@mail.abasa.test',
        verified_sending_domain = 'mail.abasa.test'
  where id;

  result := public.create_communication_draft(
    'operational',
    'reply_enabled',
    'Hello {{parent_first_name}}',
    '<p>Tvoj tata {{parent_first_name}} {{parent_last_name}}</p>',
    'Tvoj tata {{parent_first_name}} {{parent_last_name}}',
    null
  );
  v_draft_id := (result->>'draft_id')::uuid;

  result := public.update_communication_compose(
    v_draft_id, 'operational', 'reply_enabled',
    'Hello {{parent_first_name}}',
    '<p>Tvoj tata {{parent_first_name}} {{parent_last_name}}</p>',
    'Tvoj tata {{parent_first_name}} {{parent_last_name}}',
    true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'includeLinkedGuardians', false
    )
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'compose update must succeed: %', result;
  end if;

  result := public.confirm_communication_campaign_send(v_draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'two-parent confirm without selection must still send: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;

  select snapshot_html, snapshot_text
    into html, body_text
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;

  if html not like '%Tvoj tata Guardian %' then
    raise exception 'ambiguous parent context must keep Guardian fallback: %', html;
  end if;
  if html not like '%https://cdn.example.test/club-a.png%' or html not like '%Club A%' or html not like '%office-a@example.test%' then
    raise exception 'enabled branding must include club A logo, name, and official email: %', html;
  end if;
  if html like '%club-b.png%' then
    raise exception 'club A message must not use club B logo';
  end if;
  if body_text not like '%Club A%' or body_text not like '%office-a@example.test%' or body_text like '%<img%' then
    raise exception 'plain text branding must include name and email only: %', body_text;
  end if;

  select count(*) into recipient_count
  from public.communication_recipients
  where public.communication_recipients.campaign_id = v_campaign_id;
  select count(*) into parent_recipient_count
  from public.communication_recipients
  where public.communication_recipients.campaign_id = v_campaign_id
    and parent_id is not null;
  if recipient_count <> 1 or parent_recipient_count <> 0 then
    raise exception 'personalization must not add a parent recipient';
  end if;

  result := public.create_communication_draft(
    'operational',
    'reply_enabled',
    'Hello {{parent_first_name}}',
    '<p>Tvoj tata {{parent_first_name}} {{parent_last_name}}</p>',
    'Tvoj tata {{parent_first_name}} {{parent_last_name}}',
    null
  );
  v_draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    v_draft_id, 'operational', 'reply_enabled',
    'Hello {{parent_first_name}}',
    '<p>Tvoj tata {{parent_first_name}} {{parent_last_name}}</p>',
    'Tvoj tata {{parent_first_name}} {{parent_last_name}}',
    true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'includeLinkedGuardians', false,
      'personalizationParentId', v_parent_one
    )
  );
  result := public.confirm_communication_campaign_send(v_draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'explicit parent confirm must succeed: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;

  select snapshot_html, snapshot_text
    into html, body_text
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;
  if html not like '%Tvoj tata Robert Parent%' or body_text not like '%Tvoj tata Robert Parent%' then
    raise exception 'explicit parent must resolve in HTML and text: % / %', html, body_text;
  end if;
  if html like '%{{%' or body_text like '%{{%' then
    raise exception 'final output must not keep placeholders';
  end if;
  if exists (
    select 1 from public.communication_recipients
    where public.communication_recipients.campaign_id = v_campaign_id
      and parent_id is not null
  ) then
    raise exception 'selected personalization parent must not become a recipient';
  end if;
  if (
    select recipient_selection->>'personalizationParentId'
    from public.communication_drafts
    where id = v_draft_id
  ) is distinct from v_parent_one::text then
    raise exception 'draft must persist personalization parent id';
  end if;

  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Hello', '<p>Hello</p>', 'Hello', null
  );
  v_draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    v_draft_id, 'operational', 'reply_enabled',
    'Hello', '<p>Hello</p>', 'Hello', true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'includeLinkedGuardians', false,
      'personalizationParentId', v_parent_b
    )
  );
  result := public.confirm_communication_campaign_send(v_draft_id);
  if result->>'code' is distinct from 'invalid_personalization_parent' then
    raise exception 'cross-club parent must be rejected: %', result;
  end if;

  delete from public.members_parents
  where member_id = v_member_id
    and parent_id = v_parent_one;

  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Hello', '<p>Hello</p>', 'Hello', null
  );
  v_draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    v_draft_id, 'operational', 'reply_enabled',
    'Hello', '<p>Hello</p>', 'Hello', false,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'includeLinkedGuardians', false,
      'personalizationParentId', v_parent_one
    )
  );
  result := public.confirm_communication_campaign_send(v_draft_id);
  if result->>'code' is distinct from 'invalid_personalization_parent' then
    raise exception 'stale parent link must be rejected: %', result;
  end if;

  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Hello', '<p>Body</p>', 'Body', null
  );
  v_draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    v_draft_id, 'operational', 'reply_enabled',
    'Hello', '<p>Body</p>', 'Body', false,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'includeLinkedGuardians', false
    )
  );
  result := public.confirm_communication_campaign_send(v_draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'branding-disabled confirm must succeed: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  select snapshot_html, snapshot_text
    into html, body_text
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;
  if html like '%club-a.png%' or html like '%office-a@example.test%' or body_text like '%office-a@example.test%' then
    raise exception 'branding disabled must omit the optional footer: % / %', html, body_text;
  end if;

  update public.club
    set logo_url = 'javascript:alert(1)'
  where id = club_a;
  result := public.create_communication_draft(
    'operational', 'reply_enabled', 'Hello', '<p>Body</p>', 'Body', null
  );
  v_draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    v_draft_id, 'operational', 'reply_enabled',
    'Hello', '<p>Body</p>', 'Body', true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'includeLinkedGuardians', false
    )
  );
  result := public.confirm_communication_campaign_send(v_draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'invalid logo must not break confirm: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  select snapshot_html into html
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;
  if html like '%<img%' or html not like '%Club A%' then
    raise exception 'invalid logo must be omitted while name remains: %', html;
  end if;
end;
$$;
