-- ABASA Communications M1.1: parent personalization context and sent branding.
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Recipient identity stays on communication_recipients.parent_id.
-- The optional personalization parent is stored in draft recipient_selection
-- as personalizationParentId and is validated again at confirmation.
-- Sent HTML branding now includes the club logo when the URL is a safe https URL.
-- Plain-text snapshots include the club display name and club.sluzbeni_email.
-- personalizationParentId is accepted only as a positive bigint. Out-of-range
-- values return invalid_personalization_parent.
--
-- E5 confirm calls public.confirm_communication_campaign_send as the signed-in
-- manager. That SECURITY DEFINER wrapper calls the unrestricted function as the
-- function owner. EXECUTE on the unrestricted function stays revoked from
-- public, anon, authenticated, and service_role.
--
-- Rollback / mitigation:
--   Reapply the previous confirm_communication_campaign_send_unrestricted body
--   from 20261230160000_communications_e4_retry_suppression_v1.sql after the
--   E4D rename, and drop the helper functions added here.
--   Old drafts remain compatible because a missing or JSON-null
--   personalizationParentId keeps the previous Guardian fallback unless
--   exactly one linked parent exists. Empty and malformed values are rejected.

begin;

alter table public.club
  add column if not exists logo_url text;

create or replace function private.communication_email_logo_url(p_url text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_url text := btrim(coalesce(p_url, ''));
begin
  if v_url = '' or length(v_url) > 2000 then
    return null;
  end if;
  if v_url !~* '^https://[^[:space:]<>"]+$' then
    return null;
  end if;
  if position('@' in split_part(v_url, '/', 3)) > 0 then
    return null;
  end if;
  return v_url;
end;
$$;

create or replace function private.communication_branding_html(
  p_display_name text,
  p_official_email text,
  p_logo_url text
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name text := coalesce(nullif(btrim(coalesce(p_display_name, '')), ''), 'ABASA');
  v_logo text := private.communication_email_logo_url(p_logo_url);
  v_html text := '';
begin
  if v_logo is not null then
    v_html := v_html
      || '<p><img src="'
      || private.communication_escape_html(v_logo)
      || '" alt="'
      || private.communication_escape_html(v_name)
      || '" width="64" style="display:block;width:64px;height:auto;max-width:64px;border:0;" /></p>';
  end if;
  v_html := v_html || '<p>' || private.communication_escape_html(v_name) || '</p>';
  if private.is_valid_communication_email(p_official_email) then
    v_html := v_html || '<p>' || private.communication_escape_html(btrim(p_official_email)) || '</p>';
  end if;
  return v_html;
end;
$$;

create or replace function private.communication_branding_text(
  p_display_name text,
  p_official_email text
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name text := coalesce(nullif(btrim(coalesce(p_display_name, '')), ''), 'ABASA');
  v_text text := E'\n\n' || v_name;
begin
  if private.is_valid_communication_email(p_official_email) then
    v_text := v_text || E'\n' || btrim(p_official_email);
  end if;
  return v_text;
end;
$$;

create or replace function private.communication_resolve_personalization_parent(
  p_club uuid,
  p_selection jsonb
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_member_ids bigint[];
  v_member_id bigint;
  v_requested bigint;
  v_raw text;
  v_linked_count integer := 0;
  v_parent_id bigint;
begin
  v_member_ids := private.communication_selection_ids_bigint(p_selection, 'memberIds');
  if jsonb_typeof(p_selection->'personalizationParentId') is not null
     and jsonb_typeof(p_selection->'personalizationParentId') <> 'null' then
    v_raw := btrim(coalesce(p_selection->>'personalizationParentId', ''));
    if v_raw = ''
       or v_raw !~ '^[1-9][0-9]*$'
       or length(v_raw) > 19
       or (length(v_raw) = 19 and v_raw > '9223372036854775807') then
      return jsonb_build_object('ok', false, 'code', 'invalid_personalization_parent');
    end if;
    v_requested := v_raw::bigint;
  end if;

  if coalesce(array_length(v_member_ids, 1), 0) <> 1 then
    if v_requested is not null then
      return jsonb_build_object('ok', false, 'code', 'invalid_personalization_parent');
    end if;
    return jsonb_build_object('ok', true, 'parent_id', null, 'member_id', null);
  end if;

  v_member_id := v_member_ids[1];
  if not exists (
    select 1 from public.members as m
    where m.id = v_member_id and m.club_id = p_club
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid_personalization_parent');
  end if;

  select count(*) into v_linked_count
  from public.members_parents as mp
  join public.parents as p on p.id = mp.parent_id
  join public.members as m on m.id = mp.member_id
  where mp.member_id = v_member_id
    and m.club_id = p_club
    and p.club_id = p_club;

  if v_requested is not null then
    if not exists (
      select 1
      from public.members_parents as mp
      join public.parents as p on p.id = mp.parent_id
      join public.members as m on m.id = mp.member_id
      where mp.member_id = v_member_id
        and mp.parent_id = v_requested
        and m.club_id = p_club
        and p.club_id = p_club
    ) then
      return jsonb_build_object('ok', false, 'code', 'invalid_personalization_parent');
    end if;
    return jsonb_build_object(
      'ok', true,
      'parent_id', v_requested,
      'member_id', v_member_id
    );
  end if;

  if v_linked_count = 1 then
    select p.id into v_parent_id
    from public.members_parents as mp
    join public.parents as p on p.id = mp.parent_id
    join public.members as m on m.id = mp.member_id
    where mp.member_id = v_member_id
      and m.club_id = p_club
      and p.club_id = p_club;
    return jsonb_build_object(
      'ok', true,
      'parent_id', v_parent_id,
      'member_id', v_member_id
    );
  end if;

  return jsonb_build_object('ok', true, 'parent_id', null, 'member_id', v_member_id);
end;
$$;

revoke all on function private.communication_email_logo_url(text) from public, anon, authenticated;
revoke all on function private.communication_branding_html(text, text, text) from public, anon, authenticated;
revoke all on function private.communication_branding_text(text, text) from public, anon, authenticated;
revoke all on function private.communication_resolve_personalization_parent(uuid, jsonb) from public, anon, authenticated;

create or replace function public.confirm_communication_campaign_send_unrestricted(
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
  v_prepared jsonb;
  v_campaign_id uuid;
  v_draft public.communication_drafts%rowtype;
  v_campaign public.communication_campaigns%rowtype;
  v_controls public.communication_platform_controls%rowtype;
  v_settings jsonb;
  v_from text;
  v_domain text;
  v_reply text;
  v_club_name text;
  v_logo_url text;
  v_official_email text;
  v_personalization jsonb;
  v_personalization_parent_id bigint;
  v_personalization_member_id bigint;
  v_eligible integer := 0;
  v_sent_today integer := 0;
  v_queued integer := 0;
  rec record;
  v_message_id uuid;
  v_member_first text;
  v_member_last text;
  v_parent_first text;
  v_parent_last text;
  v_related_count integer;
  v_subject text;
  v_html text;
  v_text text;
  v_key text;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  select * into v_draft
  from public.communication_drafts as d
  where d.id = p_draft_id;

  if v_draft.id is null or v_draft.club_id is distinct from v_club then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  select * into v_controls from public.communication_platform_controls where id;
  if coalesce(v_controls.sending_enabled, false) is not true then
    return jsonb_build_object('ok', false, 'code', 'sending_disabled');
  end if;

  v_from := private.normalize_communication_email(v_controls.from_address);
  v_domain := lower(btrim(coalesce(v_controls.verified_sending_domain, '')));
  if v_from is null
     or v_domain = ''
     or v_domain = 'abasa.invalid'
     or split_part(v_from, '@', 2) is distinct from v_domain then
    return jsonb_build_object('ok', false, 'code', 'invalid_sender');
  end if;

  v_prepared := public.prepare_communication_campaign(p_draft_id);
  if coalesce((v_prepared->>'ok')::boolean, false) is not true then
    return v_prepared;
  end if;
  v_campaign_id := (v_prepared->>'campaign_id')::uuid;

  select * into v_draft from public.communication_drafts where id = p_draft_id;
  select * into v_campaign from public.communication_campaigns where id = v_campaign_id for update;

  if v_campaign.status is distinct from 'draft' or private.communication_campaign_is_locked(v_campaign_id) then
    return jsonb_build_object('ok', false, 'code', 'already_submitted');
  end if;

  v_settings := public.get_communication_sender_settings();
  if v_campaign.reply_mode = 'reply_enabled' then
    if coalesce((v_settings->>'reply_to_confirmed')::boolean, false) is not true
       or not private.is_valid_communication_email(v_settings->>'reply_to_email') then
      return jsonb_build_object('ok', false, 'code', 'missing_reply_to');
    end if;
    v_reply := v_settings->>'reply_to_email';
  else
    v_reply := null;
  end if;

  select c.name, c.logo_url, c.sluzbeni_email
    into v_club_name, v_logo_url, v_official_email
  from public.club as c
  where c.id = v_club;

  v_personalization := private.communication_resolve_personalization_parent(
    v_club,
    coalesce(v_draft.recipient_selection, '{}'::jsonb)
  );
  if coalesce((v_personalization->>'ok')::boolean, false) is not true then
    return v_personalization;
  end if;
  v_personalization_parent_id := nullif(v_personalization->>'parent_id', '')::bigint;
  v_personalization_member_id := nullif(v_personalization->>'member_id', '')::bigint;

  select count(*) into v_eligible
  from public.communication_recipients as r
  where r.campaign_id = v_campaign_id
    and r.skip_reason is null
    and r.email_normalized is not null;

  for rec in
    select r.*
    from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.skip_reason is null
  loop
    if private.communication_classify_email(v_club, v_campaign.category, rec.email_normalized) is not null then
      return jsonb_build_object('ok', false, 'code', 'recipient_ineligible');
    end if;
  end loop;

  select count(*) into v_sent_today
  from public.communication_messages as m
  where m.club_id = v_club
    and m.submitted_at >= date_trunc('day', now());

  select count(*) into v_queued
  from public.communication_send_jobs as j
  where j.club_id = v_club
    and j.status in ('queued', 'claimed', 'retry', 'unknown', 'reconcile');

  if v_eligible <= 0 then
    return jsonb_build_object('ok', false, 'code', 'no_eligible_recipients');
  end if;
  if v_eligible > v_controls.campaign_recipient_limit then
    return jsonb_build_object('ok', false, 'code', 'campaign_limit');
  end if;
  if v_sent_today + v_eligible > v_controls.club_daily_limit then
    return jsonb_build_object('ok', false, 'code', 'daily_limit');
  end if;
  if v_queued + v_eligible > v_controls.max_queued_per_club then
    return jsonb_build_object('ok', false, 'code', 'queue_limit');
  end if;

  for rec in
    select r.*
    from public.communication_recipients as r
    where r.campaign_id = v_campaign_id
      and r.skip_reason is null
      and r.email_normalized is not null
    order by r.email_normalized, r.id
  loop
    v_related_count := coalesce(array_length(rec.related_member_ids, 1), 0);
    v_member_first := 'Member';
    v_member_last := '';
    v_parent_first := 'Guardian';
    v_parent_last := '';

    if v_related_count = 1 then
      select m.first_name, m.last_name
        into v_member_first, v_member_last
      from public.members as m
      where m.id = rec.related_member_ids[1]
        and m.club_id = v_club;
    end if;

    if rec.parent_id is not null then
      select p.first_name, p.last_name
        into v_parent_first, v_parent_last
      from public.parents as p
      where p.id = rec.parent_id
        and p.club_id = v_club;
    elsif v_personalization_parent_id is not null
       and v_related_count = 1
       and rec.parent_id is null
       and rec.related_member_ids[1] = v_personalization_member_id then
      select p.first_name, p.last_name
        into v_parent_first, v_parent_last
      from public.parents as p
      where p.id = v_personalization_parent_id
        and p.club_id = v_club;
    end if;

    v_subject := private.communication_personalize_text(
      v_draft.subject, v_club_name, v_member_first, v_member_last, v_parent_first, v_parent_last
    );
    v_html := private.communication_personalize_html(
      v_draft.html_body, v_club_name, v_member_first, v_member_last, v_parent_first, v_parent_last
    );
    v_text := private.communication_personalize_text(
      v_draft.text_body, v_club_name, v_member_first, v_member_last, v_parent_first, v_parent_last
    );
    if coalesce(v_draft.branding_enabled, true)
       and coalesce((v_settings->>'branding_enabled')::boolean, true) then
      v_html := v_html || private.communication_branding_html(
        coalesce(v_settings->>'display_name', v_club_name, 'ABASA'),
        v_official_email,
        v_logo_url
      );
      v_text := coalesce(v_text, '') || private.communication_branding_text(
        coalesce(v_settings->>'display_name', v_club_name, 'ABASA'),
        v_official_email
      );
    end if;
    v_key := 'e4:' || v_club::text || ':' || v_campaign_id::text || ':' || rec.id::text;

    insert into public.communication_messages (
      club_id, campaign_id, status, category, snapshot_subject, snapshot_html, snapshot_text,
      from_display_name, from_address, reply_to_email, created_by, submitted_at,
      recipient_email, recipient_name, idempotency_key
    ) values (
      v_club, v_campaign_id, 'draft', v_campaign.category, v_subject, v_html, coalesce(v_text, ''),
      coalesce(v_settings->>'display_name', v_club_name, 'ABASA'),
      v_from, v_reply, v_uid, now(),
      rec.email_normalized, rec.display_name, v_key
    )
    returning id into v_message_id;

    update public.communication_recipients
      set message_id = v_message_id
    where id = rec.id;
  end loop;

  update public.communication_messages
    set status = 'queued'
  where campaign_id = v_campaign_id
    and status = 'draft'
    and idempotency_key is not null;

  insert into public.communication_send_jobs (
    club_id, campaign_id, message_id, recipient_id, idempotency_key, status
  )
  select
    m.club_id,
    m.campaign_id,
    m.id,
    r.id,
    m.idempotency_key,
    'queued'
  from public.communication_messages as m
  join public.communication_recipients as r
    on r.message_id = m.id
   and r.campaign_id = m.campaign_id
  where m.campaign_id = v_campaign_id
    and m.status = 'queued';

  perform private.refresh_communication_campaign_status(v_campaign_id);

  return jsonb_build_object(
    'ok', true,
    'campaign_id', v_campaign_id,
    'queued', v_eligible,
    'provider_called', false
  );
end;
$$;


-- Keep the unrestricted confirm callable only by its owner, which is the
-- identity used inside the SECURITY DEFINER public wrapper.
revoke all on function public.confirm_communication_campaign_send_unrestricted(uuid)
  from public, anon, authenticated, service_role;

commit;
