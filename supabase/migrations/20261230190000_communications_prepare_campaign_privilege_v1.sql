-- ABASA Communications: Prepare campaign privilege repair.
-- PREPARED ONLY. Do not apply to production from CI, Vercel, or this agent.
-- Production execution requires separate explicit approval.
--
-- Why this exists:
--   Prepare campaign locks and writes communication_campaigns.
--   authenticated may SELECT that table and must not INSERT or UPDATE it.
--   The write therefore has to run as the table owner through
--   public.prepare_communication_campaign.
--   If that function runs without the owner's table rights, PostgreSQL
--   raises SQLSTATE 42501: permission denied for table communication_campaigns.
--
-- This migration does not grant table writes to authenticated or anon.
-- It does not send email, queue delivery, or change sending gates.

begin;

do $$
declare
  v_campaign_owner name;
  v_recipient_owner name;
  v_draft_owner name;
begin
  if to_regprocedure('public.prepare_communication_campaign(uuid)') is null then
    raise exception 'prepare_communication_campaign is missing';
  end if;

  select pg_get_userbyid(c.relowner)
    into v_campaign_owner
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'communication_campaigns';

  select pg_get_userbyid(c.relowner)
    into v_recipient_owner
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'communication_recipients';

  select pg_get_userbyid(c.relowner)
    into v_draft_owner
  from pg_class as c
  join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'communication_drafts';

  if v_campaign_owner is null or v_recipient_owner is null or v_draft_owner is null then
    raise exception 'communications tables are missing';
  end if;

  if v_campaign_owner is distinct from v_recipient_owner
     or v_campaign_owner is distinct from v_draft_owner then
    raise exception 'communications table owners differ';
  end if;

  execute format(
    'alter function public.prepare_communication_campaign(uuid) owner to %I',
    v_campaign_owner
  );
end;
$$;

alter function public.prepare_communication_campaign(uuid) security definer;
alter function public.prepare_communication_campaign(uuid) set search_path = '';

revoke all on function public.prepare_communication_campaign(uuid) from public, anon;
grant execute on function public.prepare_communication_campaign(uuid) to authenticated, service_role;

revoke all on table public.communication_campaigns from public, anon, authenticated;
grant select on table public.communication_campaigns to authenticated;
grant all on table public.communication_campaigns to service_role;

revoke all on table public.communication_recipients from public, anon, authenticated;
grant select on table public.communication_recipients to authenticated;
grant all on table public.communication_recipients to service_role;

commit;
