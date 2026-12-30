-- ABASA Communications 1.0 / E3: Compose and recipient selection
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Why this additive migration exists:
--   E1 stores draft recipient_selection and reply_mode, but E2 draft updates
--   cannot persist those fields. E3 also needs a manager RPC that resolves
--   recipients from current club records and prepares a draft campaign
--   snapshot without creating messages, queueing delivery, or calling Resend.
--
-- This migration does not send email, queue campaigns, or change membership,
-- payments, coaching, or Auth data.

begin;

alter table public.communication_recipients
  drop constraint if exists communication_recipients_skip_reason_check;

alter table public.communication_recipients
  add constraint communication_recipients_skip_reason_check
  check (
    skip_reason is null
    or skip_reason in (
      'missing_email',
      'invalid_email',
      'duplicate',
      'suppressed',
      'unsubscribed',
      'preference'
    )
  );

create or replace function private.communication_selection_ids_bigint(p_selection jsonb, p_key text)
returns bigint[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    array(
      select distinct value::bigint
      from jsonb_array_elements_text(coalesce(p_selection -> p_key, '[]'::jsonb)) as value
      where value ~ '^[0-9]+$'
      order by 1
    ),
    '{}'::bigint[]
  );
$$;

create or replace function private.communication_selection_ids_uuid(p_selection jsonb, p_key text)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    array(
      select distinct value::uuid
      from jsonb_array_elements_text(coalesce(p_selection -> p_key, '[]'::jsonb)) as value
      where value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      order by 1
    ),
    '{}'::uuid[]
  );
$$;

create or replace function private.communication_selection_is_safe(p_selection jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_selection is not null
    and jsonb_typeof(p_selection) = 'object'
    and not (p_selection ? 'email')
    and not (p_selection ? 'emails')
    and position('@' in p_selection::text) = 0;
$$;

create or replace function public.update_communication_compose(
  p_draft_id uuid,
  p_category text,
  p_reply_mode text,
  p_subject text,
  p_html_body text,
  p_text_body text,
  p_branding_enabled boolean,
  p_recipient_selection jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_uid uuid;
  v_category text := lower(btrim(coalesce(p_category, '')));
  v_mode text := lower(btrim(coalesce(p_reply_mode, '')));
  v_subject text := coalesce(p_subject, '');
  v_html text := coalesce(p_html_body, '');
  v_text text := coalesce(p_text_body, '');
  v_selection jsonb := coalesce(p_recipient_selection, '{}'::jsonb);
  v_updated integer;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if p_draft_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if v_category not in ('operational', 'financial', 'marketing') then
    return jsonb_build_object('ok', false, 'code', 'invalid_category');
  end if;

  if v_mode not in ('no_reply', 'reply_enabled') then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if length(btrim(v_subject)) > 200 then
    return jsonb_build_object('ok', false, 'code', 'invalid_subject');
  end if;

  if length(v_html) > 100000 or length(v_text) > 100000 then
    return jsonb_build_object('ok', false, 'code', 'too_large');
  end if;

  if not private.communication_selection_is_safe(v_selection) then
    return jsonb_build_object('ok', false, 'code', 'invalid_selection');
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  update public.communication_drafts as d
     set category = v_category,
         reply_mode = v_mode,
         subject = v_subject,
         html_body = v_html,
         text_body = v_text,
         branding_enabled = coalesce(p_branding_enabled, true),
         recipient_selection = v_selection,
         updated_by = v_uid,
         updated_at = now()
   where d.id = p_draft_id
     and d.club_id = v_club;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  return jsonb_build_object('ok', true, 'draft_id', p_draft_id);
end;
$$;

create or replace function private.communication_classify_email(
  p_club uuid,
  p_category text,
  p_email text
)
returns text
language plpgsql
stable
set search_path = ''
as $$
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
$$;

create or replace function public.prepare_communication_campaign(
  p_draft_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_uid uuid;
  v_draft public.communication_drafts%rowtype;
  v_selection jsonb;
  v_member_ids bigint[];
  v_parent_ids bigint[];
  v_coach_ids uuid[];
  v_group_ids uuid[];
  v_program_ids uuid[];
  v_include_guardians boolean;
  v_campaign_id uuid;
  v_key text;
  v_skip text;
  v_email text;
  v_existing uuid;
  rec record;
  v_related bigint[];
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  select *
    into v_draft
  from public.communication_drafts as d
  where d.id = p_draft_id
  for update;

  if v_draft.id is null or v_draft.club_id is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if length(btrim(coalesce(v_draft.subject, ''))) = 0 then
    return jsonb_build_object('ok', false, 'code', 'invalid_subject');
  end if;

  v_selection := coalesce(v_draft.recipient_selection, '{}'::jsonb);
  if not private.communication_selection_is_safe(v_selection) then
    return jsonb_build_object('ok', false, 'code', 'invalid_selection');
  end if;

  v_member_ids := private.communication_selection_ids_bigint(v_selection, 'memberIds');
  v_parent_ids := private.communication_selection_ids_bigint(v_selection, 'parentIds');
  v_coach_ids := private.communication_selection_ids_uuid(v_selection, 'coachIds');
  v_group_ids := private.communication_selection_ids_uuid(v_selection, 'groupIds');
  v_program_ids := private.communication_selection_ids_uuid(v_selection, 'programIds');
  v_include_guardians := coalesce((v_selection ->> 'includeLinkedGuardians')::boolean, true);

  if exists (
    select 1 from unnest(v_member_ids) as selected(id)
    left join public.members as m on m.id = selected.id
    where m.id is null or m.club_id is distinct from v_club
  ) or exists (
    select 1 from unnest(v_parent_ids) as selected(id)
    left join public.parents as p on p.id = selected.id
    where p.id is null or p.club_id is distinct from v_club
  ) or exists (
    select 1 from unnest(v_coach_ids) as selected(id)
    left join public.coaches as c on c.id = selected.id
    where c.id is null or c.club_id is distinct from v_club
  ) or exists (
    select 1 from unnest(v_group_ids) as selected(id)
    left join public.groups as g on g.id = selected.id
    where g.id is null or g.club_id is distinct from v_club
  ) or exists (
    select 1 from unnest(v_program_ids) as selected(id)
    left join public.programs as p on p.id = selected.id
    where p.id is null or p.club_id is distinct from v_club
  ) then
    return jsonb_build_object('ok', false, 'code', 'cross_club');
  end if;

  v_key := 'e3-draft-' || v_draft.id::text;

  select c.id
    into v_campaign_id
  from public.communication_campaigns as c
  where c.club_id = v_club
    and c.idempotency_key = v_key
  for update;

  if v_campaign_id is not null then
    if exists (
      select 1
      from public.communication_campaigns as c
      where c.id = v_campaign_id
        and c.status is distinct from 'draft'
    ) or private.communication_campaign_is_locked(v_campaign_id) then
      return jsonb_build_object('ok', false, 'code', 'recipients_locked');
    end if;

    delete from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.club_id = v_club;

    update public.communication_campaigns as c
       set category = v_draft.category,
           reply_mode = v_draft.reply_mode,
           draft_id = v_draft.id,
           initiated_by = v_uid
     where c.id = v_campaign_id;
  else
    insert into public.communication_campaigns (
      club_id, draft_id, category, status, reply_mode, initiated_by, idempotency_key
    ) values (
      v_club, v_draft.id, v_draft.category, 'draft', v_draft.reply_mode, v_uid, v_key
    )
    returning id into v_campaign_id;
  end if;

  create temporary table if not exists pg_temp.e3_candidates (
    source_kind text not null,
    display_name text,
    email_original text,
    member_id bigint,
    parent_id bigint,
    coach_id uuid,
    group_id uuid,
    program_id uuid,
    related_member_ids bigint[] not null default '{}'::bigint[]
  ) on commit drop;

  delete from pg_temp.e3_candidates;

  insert into pg_temp.e3_candidates (
    source_kind, display_name, email_original, member_id, related_member_ids
  )
  select
    'member',
    btrim(m.first_name || ' ' || m.last_name),
    m.email,
    m.id,
    array[m.id]
  from public.members as m
  where m.club_id = v_club
    and m.id = any (v_member_ids);

  insert into pg_temp.e3_candidates (
    source_kind, display_name, email_original, member_id, group_id, program_id, related_member_ids
  )
  select distinct on (m.id)
    case when g.id = any (v_group_ids) then 'group' else 'program' end,
    btrim(m.first_name || ' ' || m.last_name),
    m.email,
    m.id,
    g.id,
    g.program_id,
    array[m.id]
  from public.members as m
  join public.members_groups as mg on mg.member_id = m.id
  join public.groups as g on g.id = mg.group_id
  where m.club_id = v_club
    and g.club_id = v_club
    and coalesce(m.active, true)
    and (
      g.id = any (v_group_ids)
      or g.program_id = any (v_program_ids)
    )
    and not (m.id = any (v_member_ids))
  order by m.id, g.id;

  insert into pg_temp.e3_candidates (
    source_kind, display_name, email_original, parent_id, member_id, related_member_ids
  )
  select
    'parent',
    btrim(p.first_name || ' ' || p.last_name),
    p.email,
    p.id,
    case
      when count(distinct m.id) filter (
        where m.id is not null
          and (
            p.id = any (v_parent_ids)
            or m.id = any (v_member_ids)
            or exists (
              select 1
              from public.members_groups as audience_mg
              join public.groups as audience_g on audience_g.id = audience_mg.group_id
              where audience_mg.member_id = m.id
                and audience_g.club_id = v_club
                and coalesce(m.active, true)
                and (
                  audience_g.id = any (v_group_ids)
                  or audience_g.program_id = any (v_program_ids)
                )
            )
          )
      ) = 1 then min(m.id) filter (
        where m.id is not null
          and (
            p.id = any (v_parent_ids)
            or m.id = any (v_member_ids)
            or exists (
              select 1
              from public.members_groups as audience_mg
              join public.groups as audience_g on audience_g.id = audience_mg.group_id
              where audience_mg.member_id = m.id
                and audience_g.club_id = v_club
                and coalesce(m.active, true)
                and (
                  audience_g.id = any (v_group_ids)
                  or audience_g.program_id = any (v_program_ids)
                )
            )
          )
      )
      else null
    end,
    coalesce(
      array_agg(distinct m.id) filter (
        where m.id is not null
          and (
            p.id = any (v_parent_ids)
            or m.id = any (v_member_ids)
            or exists (
              select 1
              from public.members_groups as audience_mg
              join public.groups as audience_g on audience_g.id = audience_mg.group_id
              where audience_mg.member_id = m.id
                and audience_g.club_id = v_club
                and coalesce(m.active, true)
                and (
                  audience_g.id = any (v_group_ids)
                  or audience_g.program_id = any (v_program_ids)
                )
            )
          )
      ),
      '{}'::bigint[]
    )
  from public.parents as p
  left join public.members_parents as mp on mp.parent_id = p.id
  left join public.members as m
    on m.id = mp.member_id
   and m.club_id = v_club
  where p.club_id = v_club
    and (
      p.id = any (v_parent_ids)
      or (
        v_include_guardians
        and exists (
          select 1
          from public.members_parents as link
          join public.members as linked
            on linked.id = link.member_id
           and linked.club_id = v_club
          where link.parent_id = p.id
            and (
              linked.id = any (v_member_ids)
              or exists (
                select 1
                from public.members_groups as mg
                join public.groups as g on g.id = mg.group_id
                where mg.member_id = linked.id
                  and g.club_id = v_club
                  and coalesce(linked.active, true)
                  and (
                    g.id = any (v_group_ids)
                    or g.program_id = any (v_program_ids)
                  )
              )
            )
        )
      )
    )
  group by p.id, p.first_name, p.last_name, p.email;

  insert into pg_temp.e3_candidates (
    source_kind, display_name, email_original, coach_id
  )
  select
    'coach',
    btrim(c.first_name || ' ' || c.last_name),
    c.email,
    c.id
  from public.coaches as c
  where c.club_id = v_club
    and c.id = any (v_coach_ids);

  for rec in
    select *
    from pg_temp.e3_candidates
    order by
      coalesce(private.normalize_communication_email(email_original), ''),
      source_kind,
      display_name,
      coalesce(member_id, 0),
      coalesce(parent_id, 0)
  loop
    v_skip := private.communication_classify_email(v_club, v_draft.category, rec.email_original);
    v_email := private.normalize_communication_email(rec.email_original);
    v_related := coalesce(rec.related_member_ids, '{}'::bigint[]);

    if v_skip is null and v_email is not null then
      select r.id
        into v_existing
      from public.communication_recipients as r
      where r.campaign_id = v_campaign_id
        and r.email_normalized = v_email
        and r.skip_reason is null;

      if v_existing is not null then
        update public.communication_recipients as r
           set related_member_ids = (
             select coalesce(array_agg(distinct value order by value), '{}'::bigint[])
             from unnest(r.related_member_ids || v_related) as value
           ),
           member_id = case
             when (
               select count(distinct value)
               from unnest(r.related_member_ids || v_related) as value
             ) = 1 then r.member_id
             else null
           end
         where r.id = v_existing;
        v_skip := 'duplicate';
      end if;
    end if;

    insert into public.communication_recipients (
      club_id,
      campaign_id,
      email_original,
      email_normalized,
      display_name,
      source_kind,
      member_id,
      parent_id,
      coach_id,
      group_id,
      program_id,
      related_member_ids,
      skip_reason
    ) values (
      v_club,
      v_campaign_id,
      rec.email_original,
      v_email,
      rec.display_name,
      rec.source_kind,
      rec.member_id,
      rec.parent_id,
      rec.coach_id,
      rec.group_id,
      rec.program_id,
      v_related,
      v_skip
    );
  end loop;

  return jsonb_build_object(
    'ok', true,
    'campaign_id', v_campaign_id,
    'status', 'draft',
    'queued', false,
    'provider_called', false
  );
end;
$$;

revoke all on function private.communication_selection_ids_bigint(jsonb, text) from public, anon, authenticated;
revoke all on function private.communication_selection_ids_uuid(jsonb, text) from public, anon, authenticated;
revoke all on function private.communication_selection_is_safe(jsonb) from public, anon, authenticated;
revoke all on function private.communication_classify_email(uuid, text, text) from public, anon, authenticated;

revoke all on function public.update_communication_compose(uuid, text, text, text, text, text, boolean, jsonb) from public, anon;
revoke all on function public.prepare_communication_campaign(uuid) from public, anon;

grant execute on function public.update_communication_compose(uuid, text, text, text, text, text, boolean, jsonb) to authenticated, service_role;
grant execute on function public.prepare_communication_campaign(uuid) to authenticated, service_role;

commit;
