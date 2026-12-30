-- ABASA Communications 1.0 / E4D: controlled single-email activation gate.
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Scope:
--   Restrict Confirm to the authorised E4D campaign while e4d_only_confirm is true.
--   The general confirm path stays unchanged while that flag is false.
--   Sending stays disabled. This migration does not open gates, send email,
--   create sender rows, or change Auth, membership, payments, or coaching data.

begin;

alter table public.communication_platform_controls
  add column if not exists e4d_only_confirm boolean not null default false;

create or replace function private.communication_e4d_only_confirm()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select c.e4d_only_confirm from public.communication_platform_controls as c where c.id),
    false
  );
$$;

create or replace function private.communication_e4d_confirm_code(p_draft_id uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_draft public.communication_drafts%rowtype;
  v_campaign public.communication_campaigns%rowtype;
  v_controls public.communication_platform_controls%rowtype;
  v_selection jsonb;
  v_eligible integer;
  v_recipient public.communication_recipients%rowtype;
  v_coach public.coaches%rowtype;
  v_attachments integer;
  v_active integer;
  v_expected text := private.communication_e4d_normalize_text(
    'This is an authorised ABASA Communications E4D test message. Recipient: vesna@gkaura.com Purpose: Verification of Resend delivery and webhook processing. No action is required. ABASA Communications'
  );
begin
  if p_draft_id is distinct from '2e3f98a5-deeb-4e70-99bd-10522705c9f9'::uuid then
    return 'not_authorised';
  end if;

  select * into v_draft
  from public.communication_drafts
  where id = p_draft_id;
  if v_draft.id is null then
    return 'not_found';
  end if;
  if v_draft.club_id is distinct from '8d68c250-ee1d-4f72-b2f1-474078e4a177'::uuid then
    return 'wrong_club';
  end if;

  select * into v_campaign
  from public.communication_campaigns
  where draft_id = p_draft_id;
  if v_campaign.id is distinct from '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid then
    return 'wrong_campaign';
  end if;
  if v_campaign.club_id is distinct from v_draft.club_id
     or v_campaign.status is distinct from 'draft' then
    return 'already_submitted';
  end if;

  if exists (
    select 1
    from public.communication_messages as m
    where m.campaign_id = v_campaign.id
  ) then
    return 'already_submitted';
  end if;

  select count(*) into v_active
  from public.communication_send_jobs as j
  where j.status in ('queued', 'claimed', 'retry', 'unknown', 'reconcile');
  if v_active <> 0 then
    return 'active_jobs';
  end if;

  v_selection := coalesce(v_draft.recipient_selection, '{}'::jsonb);
  if private.communication_selection_ids_bigint(v_selection, 'memberIds') <> '{}'::bigint[]
     or private.communication_selection_ids_bigint(v_selection, 'parentIds') <> '{}'::bigint[]
     or private.communication_selection_ids_uuid(v_selection, 'groupIds') <> '{}'::uuid[]
     or private.communication_selection_ids_uuid(v_selection, 'programIds') <> '{}'::uuid[]
     or private.communication_selection_ids_uuid(v_selection, 'coachIds')
          <> array['933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid]
     or coalesce((v_selection ->> 'includeLinkedGuardians')::boolean, true) is not false then
    return 'audience_expansion';
  end if;

  if v_draft.category is distinct from 'operational'
     or v_campaign.category is distinct from 'operational' then
    return 'wrong_category';
  end if;
  if v_draft.reply_mode is distinct from 'no_reply'
     or v_campaign.reply_mode is distinct from 'no_reply' then
    return 'reply_not_allowed';
  end if;
  if v_draft.branding_enabled is not false then
    return 'branding_not_allowed';
  end if;
  if btrim(coalesce(v_draft.subject, ''))
       is distinct from 'ABASA Communications E4D - Controlled Delivery Test' then
    return 'wrong_subject';
  end if;
  if private.communication_e4d_normalize_text(v_draft.text_body) is distinct from v_expected
     or private.communication_e4d_normalize_text(
          regexp_replace(coalesce(v_draft.html_body, ''), '<[^>]+>', ' ', 'g')
        ) is distinct from v_expected then
    return 'wrong_body';
  end if;

  select count(*) into v_attachments
  from public.communication_attachments as a
  where a.draft_id = v_draft.id;
  if v_attachments <> 0 then
    return 'attachments_not_allowed';
  end if;

  select count(*) into v_eligible
  from public.communication_recipients as r
  where r.campaign_id = v_campaign.id
    and r.skip_reason is null
    and r.email_normalized is not null;
  if v_eligible is distinct from 1 then
    return 'recipient_count';
  end if;

  select * into v_recipient
  from public.communication_recipients as r
  where r.campaign_id = v_campaign.id
    and r.skip_reason is null
    and r.email_normalized is not null;
  if lower(btrim(coalesce(v_recipient.email_normalized, ''))) is distinct from 'vesna@gkaura.com'
     or v_recipient.source_kind is distinct from 'coach'
     or v_recipient.coach_id is distinct from '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid
     or v_recipient.member_id is not null
     or v_recipient.parent_id is not null
     or v_recipient.group_id is not null
     or v_recipient.program_id is not null then
    return 'wrong_recipient';
  end if;

  select * into v_coach
  from public.coaches
  where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid;
  if v_coach.id is null
     or v_coach.club_id is distinct from v_draft.club_id
     or v_coach.active is not true
     or lower(btrim(coalesce(v_coach.email, ''))) is distinct from 'vesna@gkaura.com' then
    return 'wrong_source';
  end if;

  select * into v_controls from public.communication_platform_controls where id;
  if lower(btrim(coalesce(v_controls.from_address, ''))) is distinct from 'notifications@mail.a-basa.com'
     or lower(btrim(coalesce(v_controls.verified_sending_domain, ''))) is distinct from 'mail.a-basa.com' then
    return 'sender_not_configured';
  end if;

  return null;
end;
$$;

do $$
begin
  if exists (
    select 1
    from pg_proc as p
    join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'confirm_communication_campaign_send'
  ) and not exists (
    select 1
    from pg_proc as p
    join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'confirm_communication_campaign_send_unrestricted'
  ) then
    alter function public.confirm_communication_campaign_send(uuid)
      rename to confirm_communication_campaign_send_unrestricted;
  end if;
end;
$$;

revoke all on function public.confirm_communication_campaign_send_unrestricted(uuid)
  from public, anon, authenticated, service_role;

create or replace function public.confirm_communication_campaign_send(
  p_draft_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.communication_e4d_only_confirm() then
    return jsonb_build_object('ok', false, 'code', 'e4d_confirm_required');
  end if;
  return public.confirm_communication_campaign_send_unrestricted(p_draft_id);
end;
$$;

create or replace function public.confirm_communication_e4d_campaign_send(
  p_draft_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_code text;
  v_prepared jsonb;
  v_result jsonb;
  v_messages integer;
  v_jobs integer;
  v_coach public.coaches%rowtype;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if (v_gate->>'club_id')::uuid is distinct from '8d68c250-ee1d-4f72-b2f1-474078e4a177'::uuid then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  if p_draft_id is distinct from '2e3f98a5-deeb-4e70-99bd-10522705c9f9'::uuid then
    return jsonb_build_object('ok', false, 'code', 'not_authorised');
  end if;

  -- Match Prepare's lock order: draft first, then the coach. FOR NO KEY UPDATE
  -- still blocks coach email or active changes, and it does not conflict with
  -- the FOR KEY SHARE lock that a recipient insert takes on coaches.id.
  perform 1
  from public.communication_drafts
  where id = p_draft_id
  for update;

  perform 1
  from public.coaches
  where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid
  for no key update;

  if not private.communication_e4d_only_confirm() then
    return jsonb_build_object('ok', false, 'code', 'e4d_inactive');
  end if;

  if not private.communication_sending_enabled() then
    return jsonb_build_object('ok', false, 'code', 'sending_disabled');
  end if;

  v_code := private.communication_e4d_confirm_code(p_draft_id);
  if v_code is not null then
    return jsonb_build_object('ok', false, 'code', v_code);
  end if;

  -- Prepare refreshes the live coach address. Recheck before any queue write.
  v_prepared := public.prepare_communication_campaign(p_draft_id);
  if coalesce((v_prepared->>'ok')::boolean, false) is not true then
    return v_prepared;
  end if;
  if (v_prepared->>'campaign_id') is distinct from '2b391b43-afcf-4344-a4da-ee8fa449c0d4' then
    return jsonb_build_object('ok', false, 'code', 'wrong_campaign');
  end if;

  v_code := private.communication_e4d_confirm_code(p_draft_id);
  if v_code is not null then
    return jsonb_build_object('ok', false, 'code', v_code);
  end if;

  begin
    v_result := public.confirm_communication_campaign_send_unrestricted(p_draft_id);
    if coalesce((v_result->>'ok')::boolean, false) is not true then
      return v_result;
    end if;

    if (v_result->>'campaign_id') is distinct from '2b391b43-afcf-4344-a4da-ee8fa449c0d4'
       or coalesce((v_result->>'queued')::integer, 0) is distinct from 1
       or coalesce((v_result->>'provider_called')::boolean, true) is not false then
      raise exception 'e4d_unexpected_queue';
    end if;

    select count(*) into v_messages
    from public.communication_messages as m
    where m.campaign_id = '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid;
    select count(*) into v_jobs
    from public.communication_send_jobs as j
    where j.campaign_id = '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid
      and j.status = 'queued';

    if v_messages is distinct from 1 or v_jobs is distinct from 1 then
      raise exception 'e4d_unexpected_queue';
    end if;

    if not exists (
      select 1
      from public.communication_messages as m
      where m.campaign_id = '2b391b43-afcf-4344-a4da-ee8fa449c0d4'::uuid
        and lower(btrim(coalesce(m.recipient_email, ''))) = 'vesna@gkaura.com'
        and lower(btrim(coalesce(m.from_address, ''))) = 'notifications@mail.a-basa.com'
        and m.reply_to_email is null
    ) then
      raise exception 'e4d_unexpected_queue';
    end if;

    select * into v_coach
    from public.coaches
    where id = '933fc3d0-47f9-454e-a1bc-45e72c02cdb3'::uuid;
    if v_coach.id is null
       or v_coach.club_id is distinct from '8d68c250-ee1d-4f72-b2f1-474078e4a177'::uuid
       or v_coach.active is not true
       or lower(btrim(coalesce(v_coach.email, ''))) is distinct from 'vesna@gkaura.com' then
      raise exception 'e4d_unexpected_queue';
    end if;
  exception
    when raise_exception then
      if SQLERRM is distinct from 'e4d_unexpected_queue' then
        raise;
      end if;
      return jsonb_build_object('ok', false, 'code', 'unexpected_queue');
  end;

  return v_result || jsonb_build_object('provider_called', false);
end;
$$;

revoke all on function private.communication_e4d_only_confirm() from public, anon, authenticated;
revoke all on function private.communication_e4d_confirm_code(uuid) from public, anon, authenticated;
revoke all on function public.confirm_communication_campaign_send(uuid) from public, anon;
revoke all on function public.confirm_communication_e4d_campaign_send(uuid) from public, anon;

grant execute on function public.confirm_communication_campaign_send(uuid) to authenticated, service_role;
grant execute on function public.confirm_communication_e4d_campaign_send(uuid) to authenticated, service_role;

commit;
