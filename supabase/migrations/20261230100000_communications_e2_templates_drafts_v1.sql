-- ABASA Communications 1.0 / E2: Templates and drafts
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Why this additive migration exists:
--   E1 can create templates and drafts, and managers can read them.
--   E1 grants authenticated users SELECT only. There is no UPDATE or DELETE
--   policy and no update/delete RPC, so edit, save, duplicate follow-up, and
--   delete cannot be performed through the existing secure write path.
--   E1 also stores branding only on club sender settings. Templates and drafts
--   have no branding preference column, so a per-record branding choice cannot
--   be saved without an additive field.
--
-- This migration does not send email, create recipients, queue campaigns,
-- or change existing membership, payments, coaching, or Auth data.

begin;

alter table public.communication_templates
  add column if not exists branding_enabled boolean not null default true;

alter table public.communication_drafts
  add column if not exists branding_enabled boolean not null default true;

create or replace function public.update_communication_template(
  p_template_id uuid,
  p_name text,
  p_category text,
  p_subject text,
  p_html_body text,
  p_text_body text,
  p_branding_enabled boolean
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
  v_name text := btrim(coalesce(p_name, ''));
  v_subject text := btrim(coalesce(p_subject, ''));
  v_html text := coalesce(p_html_body, '');
  v_text text := coalesce(p_text_body, '');
  v_updated integer;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if p_template_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if v_category not in ('operational', 'financial', 'marketing') then
    return jsonb_build_object('ok', false, 'code', 'invalid_category');
  end if;

  if length(v_name) = 0 or length(v_name) > 120 then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  if length(v_subject) = 0 or length(v_subject) > 200 then
    return jsonb_build_object('ok', false, 'code', 'invalid_subject');
  end if;

  if length(v_html) > 100000 or length(v_text) > 100000 then
    return jsonb_build_object('ok', false, 'code', 'too_large');
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  update public.communication_templates as t
     set name = v_name,
         category = v_category,
         subject = v_subject,
         html_body = v_html,
         text_body = v_text,
         branding_enabled = coalesce(p_branding_enabled, true),
         updated_by = v_uid,
         updated_at = now()
   where t.id = p_template_id
     and t.club_id = v_club;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  return jsonb_build_object('ok', true, 'template_id', p_template_id);
end;
$$;

create or replace function public.delete_communication_template(
  p_template_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_deleted integer;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if p_template_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  delete from public.communication_templates as t
   where t.id = p_template_id
     and t.club_id = v_club;

  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  return jsonb_build_object('ok', true);
exception
  when foreign_key_violation then
    return jsonb_build_object('ok', false, 'code', 'in_use');
end;
$$;

create or replace function public.update_communication_draft(
  p_draft_id uuid,
  p_category text,
  p_subject text,
  p_html_body text,
  p_text_body text,
  p_branding_enabled boolean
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
  v_subject text := coalesce(p_subject, '');
  v_html text := coalesce(p_html_body, '');
  v_text text := coalesce(p_text_body, '');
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

  if length(btrim(v_subject)) > 200 then
    return jsonb_build_object('ok', false, 'code', 'invalid_subject');
  end if;

  if length(v_html) > 100000 or length(v_text) > 100000 then
    return jsonb_build_object('ok', false, 'code', 'too_large');
  end if;

  v_club := (v_gate->>'club_id')::uuid;
  v_uid := (v_gate->>'user_id')::uuid;

  update public.communication_drafts as d
     set category = v_category,
         subject = v_subject,
         html_body = v_html,
         text_body = v_text,
         branding_enabled = coalesce(p_branding_enabled, true),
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

create or replace function public.delete_communication_draft(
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
  v_deleted integer;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  if p_draft_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid');
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  delete from public.communication_drafts as d
   where d.id = p_draft_id
     and d.club_id = v_club;

  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  return jsonb_build_object('ok', true);
exception
  when foreign_key_violation then
    return jsonb_build_object('ok', false, 'code', 'in_use');
end;
$$;

create or replace function public.set_communication_template_branding(
  p_template_id uuid,
  p_branding_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_updated integer;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  update public.communication_templates as t
     set branding_enabled = coalesce(p_branding_enabled, true),
         updated_at = now()
   where t.id = p_template_id
     and t.club_id = v_club;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.set_communication_draft_branding(
  p_draft_id uuid,
  p_branding_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gate jsonb;
  v_club uuid;
  v_updated integer;
begin
  v_gate := private.require_communication_manager();
  if coalesce((v_gate->>'ok')::boolean, false) is not true then
    return v_gate;
  end if;

  v_club := (v_gate->>'club_id')::uuid;

  update public.communication_drafts as d
     set branding_enabled = coalesce(p_branding_enabled, true),
         updated_at = now()
   where d.id = p_draft_id
     and d.club_id = v_club;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.update_communication_template(uuid, text, text, text, text, text, boolean) from public, anon;
revoke all on function public.delete_communication_template(uuid) from public, anon;
revoke all on function public.update_communication_draft(uuid, text, text, text, text, boolean) from public, anon;
revoke all on function public.delete_communication_draft(uuid) from public, anon;
revoke all on function public.set_communication_template_branding(uuid, boolean) from public, anon;
revoke all on function public.set_communication_draft_branding(uuid, boolean) from public, anon;

grant execute on function public.update_communication_template(uuid, text, text, text, text, text, boolean) to authenticated, service_role;
grant execute on function public.delete_communication_template(uuid) to authenticated, service_role;
grant execute on function public.update_communication_draft(uuid, text, text, text, text, boolean) to authenticated, service_role;
grant execute on function public.delete_communication_draft(uuid) to authenticated, service_role;
grant execute on function public.set_communication_template_branding(uuid, boolean) to authenticated, service_role;
grant execute on function public.set_communication_draft_branding(uuid, boolean) to authenticated, service_role;

commit;
