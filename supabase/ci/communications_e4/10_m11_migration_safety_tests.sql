-- Isolated M1.1 migration safety checks. Local database only.
-- Covers confirm privileges, parent-id bounds, and official club email branding.

do $$
begin
  if has_function_privilege('authenticated', 'public.confirm_communication_campaign_send(uuid)', 'execute') is not true then
    raise exception 'authenticated must execute the public confirm wrapper';
  end if;
  if has_function_privilege('service_role', 'public.confirm_communication_campaign_send(uuid)', 'execute') is not true then
    raise exception 'service_role must execute the public confirm wrapper';
  end if;
  if has_function_privilege('anon', 'public.confirm_communication_campaign_send(uuid)', 'execute') then
    raise exception 'anon must not execute the public confirm wrapper';
  end if;
  if has_function_privilege('authenticated', 'public.confirm_communication_campaign_send_unrestricted(uuid)', 'execute')
     or has_function_privilege('service_role', 'public.confirm_communication_campaign_send_unrestricted(uuid)', 'execute')
     or has_function_privilege('anon', 'public.confirm_communication_campaign_send_unrestricted(uuid)', 'execute') then
    raise exception 'unrestricted confirm must stay revoked from client roles';
  end if;
end;
$$;

do $$
declare
  club_a uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  club_b uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  owner_a uuid := '77777777-7777-4777-8777-777777777777';
  owner_b uuid := '88888888-8888-4888-8888-888888888888';
  member_user uuid := '99999999-9999-4999-8999-999999999999';
  v_member_id bigint;
  v_parent_id bigint;
  v_unlinked_id bigint;
  v_parent_b bigint;
  v_draft_id uuid;
  v_campaign_id uuid;
  result jsonb;
  html text;
  body_text text;
  reply_to text;
  from_address text;
  recipient_email text;
  recipient_count integer;
  parent_recipient_count integer;
  bad_ids text[] := array[
    '',
    'abc',
    '-4',
    '0',
    '01',
    '9223372036854775808',
    '999999999999999999999'
  ];
  bad_id text;
begin
  insert into public.club (id, name, sluzbeni_email, logo_url) values
    (club_a, 'Club C', 'office-c@example.test', 'https://cdn.example.test/club-c.png'),
    (club_b, 'Club D', 'office-d@example.test', 'https://cdn.example.test/club-d.png');

  insert into public.profiles (id, club_id, role, is_owner, coach_access) values
    (owner_a, club_a, 'owner', true, false),
    (owner_b, club_b, 'owner', true, false),
    (member_user, club_a, 'member', false, false);

  insert into public.members (club_id, first_name, last_name, email)
  values (club_a, 'Paola', 'Member', 'paola-c@example.test')
  returning id into v_member_id;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Robert', 'Parent', 'robert-c@example.test')
  returning id into v_parent_id;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Unlinked', 'Parent', 'unlinked-c@example.test')
  returning id into v_unlinked_id;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_b, 'Other', 'Club', 'other-d@example.test')
  returning id into v_parent_b;

  insert into public.members_parents (member_id, parent_id, relation)
  values (v_member_id, v_parent_id, 'father');

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  result := public.save_communication_sender_settings(
    'Club C', 'reply_enabled', 'replies-c@example.test', true, true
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
    'operational', 'reply_enabled',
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
      'personalizationParentId', v_parent_id
    )
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'compose update must succeed: %', result;
  end if;

  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  execute 'set local role authenticated';
  result := public.confirm_communication_campaign_send(v_draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'authenticated manager confirm must succeed: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;

  begin
    result := public.confirm_communication_campaign_send_unrestricted(v_draft_id);
    raise exception 'authenticated must not execute unrestricted confirm';
  exception
    when insufficient_privilege then
      null;
  end;

  execute 'reset role';

  select communication_messages.snapshot_html,
         communication_messages.snapshot_text,
         communication_messages.reply_to_email,
         communication_messages.from_address,
         communication_messages.recipient_email
    into html, body_text, reply_to, from_address, recipient_email
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;

  if html not like '%https://cdn.example.test/club-c.png%'
     or html not like '%Club C%'
     or html not like '%office-c@example.test%'
     or html like '%club-d.png%'
     or html like '%office-d@example.test%'
     or html like '%replies-c@example.test%' then
    raise exception 'branding must use club C logo, name, and official email: %', html;
  end if;
  if body_text not like '%Club C%'
     or body_text not like '%office-c@example.test%'
     or body_text like '%replies-c@example.test%'
     or body_text like '%<img%' then
    raise exception 'plain text branding must use the official club email: %', body_text;
  end if;
  if html not like '%Tvoj tata Robert Parent%' or body_text not like '%Tvoj tata Robert Parent%' then
    raise exception 'valid linked parent must personalize: % / %', html, body_text;
  end if;
  if reply_to is distinct from 'replies-c@example.test' then
    raise exception 'reply-to must stay the confirmed sender setting: %', reply_to;
  end if;
  if from_address is distinct from 'noreply@mail.abasa.test' then
    raise exception 'from address must stay unchanged: %', from_address;
  end if;
  if recipient_email is distinct from 'paola-c@example.test' then
    raise exception 'recipient identity must stay the member: %', recipient_email;
  end if;

  select count(*) into recipient_count
  from public.communication_recipients
  where public.communication_recipients.campaign_id = v_campaign_id;
  select count(*) into parent_recipient_count
  from public.communication_recipients
  where public.communication_recipients.campaign_id = v_campaign_id
    and parent_id is not null;
  if recipient_count <> 1 or parent_recipient_count <> 0 then
    raise exception 'personalization must not add a guardian recipient';
  end if;

  perform set_config('request.jwt.claim.sub', member_user::text, true);
  execute 'set local role authenticated';
  result := public.confirm_communication_campaign_send(v_draft_id);
  if result->>'code' is distinct from 'forbidden' then
    raise exception 'member confirm must be rejected: %', result;
  end if;
  execute 'reset role';

  perform set_config('request.jwt.claim.sub', owner_b::text, true);
  execute 'set local role authenticated';
  result := public.confirm_communication_campaign_send(v_draft_id);
  if result->>'code' is distinct from 'not_found' then
    raise exception 'cross-club confirm must be rejected: %', result;
  end if;
  execute 'reset role';

  execute 'set local role anon';
  begin
    result := public.confirm_communication_campaign_send(v_draft_id);
    raise exception 'anon must not execute confirm';
  exception
    when insufficient_privilege then
      null;
  end;
  execute 'reset role';

  execute 'set local role service_role';
  begin
    result := public.confirm_communication_campaign_send_unrestricted(v_draft_id);
    raise exception 'service_role must not execute unrestricted confirm';
  exception
    when insufficient_privilege then
      null;
  end;
  execute 'reset role';

  perform set_config('request.jwt.claim.sub', owner_a::text, true);

  foreach bad_id in array bad_ids loop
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
        'personalizationParentId', bad_id
      )
    );
    begin
      result := public.confirm_communication_campaign_send(v_draft_id);
    exception
      when others then
        raise exception 'invalid parent id % raised %', bad_id, sqlerrm;
    end;
    if result->>'code' is distinct from 'invalid_personalization_parent' then
      raise exception 'invalid parent id % must fail safely: %', bad_id, result;
    end if;
  end loop;

  result := private.communication_resolve_personalization_parent(
    club_a,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'personalizationParentId', 9223372036854775808::numeric
    )
  );
  if result->>'code' is distinct from 'invalid_personalization_parent' then
    raise exception 'numeric parent id above bigint must fail safely: %', result;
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
      'personalizationParentId', v_unlinked_id
    )
  );
  result := public.confirm_communication_campaign_send(v_draft_id);
  if result->>'code' is distinct from 'invalid_personalization_parent' then
    raise exception 'unlinked parent must be rejected: %', result;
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
    and parent_id = v_parent_id;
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
      'personalizationParentId', v_parent_id
    )
  );
  result := public.confirm_communication_campaign_send(v_draft_id);
  if result->>'code' is distinct from 'invalid_personalization_parent' then
    raise exception 'stale parent must be rejected: %', result;
  end if;

  insert into public.members_parents (member_id, parent_id, relation)
  values (v_member_id, v_parent_id, 'father');

  update public.club set sluzbeni_email = null where id = club_a;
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
    raise exception 'missing official email must not block confirm: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  select snapshot_html, snapshot_text into html, body_text
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;
  if html not like '%Club C%' or html like '%@%' or body_text like '%@%' then
    raise exception 'missing official email must be omitted: % / %', html, body_text;
  end if;

  update public.club set sluzbeni_email = 'not-an-email' where id = club_a;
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
    raise exception 'invalid official email must not block confirm: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  select snapshot_html, snapshot_text into html, body_text
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;
  if html like '%not-an-email%' or body_text like '%not-an-email%' or html not like '%Club C%' then
    raise exception 'invalid official email must be omitted: % / %', html, body_text;
  end if;

  update public.club set sluzbeni_email = 'office-c@example.test' where id = club_a;
  result := public.create_communication_draft(
    'operational', 'reply_enabled',
    'Hello {{parent_first_name}}',
    '<p>Tvoj tata {{parent_first_name}}</p>',
    'Tvoj tata {{parent_first_name}}',
    null
  );
  v_draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    v_draft_id, 'operational', 'reply_enabled',
    'Hello {{parent_first_name}}',
    '<p>Tvoj tata {{parent_first_name}}</p>',
    'Tvoj tata {{parent_first_name}}',
    true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'includeLinkedGuardians', false,
      'personalizationParentId', null
    )
  );
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'compose must accept a JSON null personalization parent: %', result;
  end if;
  result := public.confirm_communication_campaign_send(v_draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'JSON null personalization parent must not block confirm: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  select snapshot_html into html
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;
  if html not like '%Tvoj tata Robert%' then
    raise exception 'JSON null with one linked parent must keep sole-parent personalization: %', html;
  end if;

  insert into public.parents (club_id, first_name, last_name, email)
  values (club_a, 'Vesna', 'Parent', 'vesna-c@example.test')
  returning id into v_unlinked_id;
  insert into public.members_parents (member_id, parent_id, relation)
  values (v_member_id, v_unlinked_id, 'mother');

  result := public.create_communication_draft(
    'operational', 'reply_enabled',
    'Hello {{parent_first_name}}',
    '<p>Tvoj tata {{parent_first_name}}</p>',
    'Tvoj tata {{parent_first_name}}',
    null
  );
  v_draft_id := (result->>'draft_id')::uuid;
  result := public.update_communication_compose(
    v_draft_id, 'operational', 'reply_enabled',
    'Hello {{parent_first_name}}',
    '<p>Tvoj tata {{parent_first_name}}</p>',
    'Tvoj tata {{parent_first_name}}',
    true,
    jsonb_build_object(
      'memberIds', jsonb_build_array(v_member_id),
      'includeLinkedGuardians', false,
      'personalizationParentId', null
    )
  );
  result := public.confirm_communication_campaign_send(v_draft_id);
  if coalesce((result->>'ok')::boolean, false) is not true then
    raise exception 'JSON null with two linked parents must still confirm: %', result;
  end if;
  v_campaign_id := (result->>'campaign_id')::uuid;
  select snapshot_html into html
  from public.communication_messages
  where public.communication_messages.campaign_id = v_campaign_id;
  if html not like '%Tvoj tata Guardian%' then
    raise exception 'JSON null with two linked parents must keep Guardian fallback: %', html;
  end if;
  if exists (
    select 1 from public.communication_recipients
    where public.communication_recipients.campaign_id = v_campaign_id
      and parent_id is not null
  ) then
    raise exception 'JSON null personalization must not add a guardian recipient';
  end if;
end;
$$;
