-- Focused RLS / GRANT hardening for confirmed production weaknesses.
--
-- Authoritative baseline: owner-verified production metadata (abasa-sport),
-- NOT repository schema.sql (known drift on public.club policies).
--
-- Addresses:
-- 1) club_owner_can_update_logo — UPDATE USING/CHECK auth.role()='authenticated'
-- 2) public.create_club(text) EXECUTE granted to anon + authenticated
-- 3) Unnecessary TRUNCATE / REFERENCES / TRIGGER on priority tables
--
-- Application dependency (verified in repo):
-- - Club settings + logo_url updates use service-role server actions
--   (app/dashboard/club/_lib/actions.ts → getClubContext admin client).
-- - No TypeScript caller of rpc('create_club').
-- Therefore: revoke direct client UPDATE on public.club; do NOT add a
-- replacement authenticated UPDATE policy; harden/revoke create_club EXECUTE.
--
-- DO NOT apply to production from this agent. Owner applies after review.
-- No destructive data operations. No unrelated table policy rewrites.

begin;

-- ---------------------------------------------------------------------------
-- Preconditions (fail closed on unexpected drift)
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.club') is null then
    raise exception 'BLOCKED: public.club missing';
  end if;

  if not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'club'
      and c.relkind = 'r'
      and c.relrowsecurity
  ) then
    raise exception 'BLOCKED: public.club RLS is not enabled';
  end if;

  if to_regprocedure('public.create_club(text)') is null then
    raise exception 'BLOCKED: public.create_club(text) missing';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- A) Club UPDATE: remove unsafe policy; block direct client UPDATE
-- ---------------------------------------------------------------------------
-- Legitimate Manager Workspace club UPDATE paths use service_role and bypass RLS.
drop policy if exists "club_owner_can_update_logo" on public.club;

revoke update on table public.club from anon, authenticated;

-- ---------------------------------------------------------------------------
-- B) create_club RPC: deny anon/authenticated EXECUTE; harden definer body
-- ---------------------------------------------------------------------------
revoke all on function public.create_club(text) from public;
revoke all on function public.create_club(text) from anon, authenticated;
grant execute on function public.create_club(text) to service_role;

-- Defense in depth if EXECUTE is re-granted later:
-- require authenticated uid; block second club unless superadmin;
-- pin search_path; schema-qualify writes.
create or replace function public.create_club(club_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_club_id uuid;
  caller_role text;
  caller_club_id uuid;
begin
  if auth.uid() is null then
    raise exception 'create_club requires an authenticated user';
  end if;

  select p.role, p.club_id
  into caller_role, caller_club_id
  from public.profiles as p
  where p.id = auth.uid();

  if caller_club_id is not null and coalesce(caller_role, '') <> 'superadmin' then
    raise exception 'create_club denied: profile already linked to a club';
  end if;

  insert into public.club as c (name)
  values (club_name)
  returning c.id into new_club_id;

  update public.profiles as p
  set club_id = new_club_id,
      is_owner = true
  where p.id = auth.uid();

  return new_club_id;
end;
$$;

revoke all on function public.create_club(text) from public;
revoke all on function public.create_club(text) from anon, authenticated;
grant execute on function public.create_club(text) to service_role;

-- Anon must not insert clubs via the PUBLIC INSERT policy path.
revoke insert on table public.club from anon;

-- ---------------------------------------------------------------------------
-- C) Dangerous table privileges unused by PostgREST app paths
-- ---------------------------------------------------------------------------
revoke truncate, references, trigger on table public.club from anon, authenticated;
revoke truncate, references, trigger on table public.profiles from anon, authenticated;
revoke truncate, references, trigger on table public.parents from anon, authenticated;
revoke truncate, references, trigger on table public.payments from anon, authenticated;
revoke truncate, references, trigger on table public.groups from anon, authenticated;
revoke truncate, references, trigger on table public.members from anon, authenticated;
revoke truncate, references, trigger on table public.members_parents from anon, authenticated;
revoke truncate, references, trigger on table public.members_groups from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Postconditions (fail closed)
-- ---------------------------------------------------------------------------
do $$
declare
  bad_update_policy boolean;
  anon_exec boolean;
  auth_exec boolean;
begin
  select exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'club'
      and policyname = 'club_owner_can_update_logo'
  ) into bad_update_policy;

  if bad_update_policy then
    raise exception 'BLOCKED: club_owner_can_update_logo still present after drop';
  end if;

  select has_function_privilege('anon', 'public.create_club(text)', 'execute')
  into anon_exec;
  select has_function_privilege('authenticated', 'public.create_club(text)', 'execute')
  into auth_exec;

  if anon_exec then
    raise exception 'BLOCKED: anon retains EXECUTE on public.create_club(text)';
  end if;
  if auth_exec then
    raise exception 'BLOCKED: authenticated retains EXECUTE on public.create_club(text)';
  end if;

  if has_table_privilege('anon', 'public.club', 'update')
     or has_table_privilege('authenticated', 'public.club', 'update') then
    raise exception 'BLOCKED: anon/authenticated still hold UPDATE on public.club';
  end if;

  if has_table_privilege('anon', 'public.club', 'insert') then
    raise exception 'BLOCKED: anon still holds INSERT on public.club';
  end if;

  if has_table_privilege('anon', 'public.club', 'truncate')
     or has_table_privilege('authenticated', 'public.members', 'truncate') then
    raise exception 'BLOCKED: TRUNCATE still granted on a hardened table';
  end if;
end
$$;

commit;
