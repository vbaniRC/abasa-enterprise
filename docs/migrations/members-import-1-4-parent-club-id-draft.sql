-- =============================================================================
-- DRAFT ONLY — Members Import 1.4 parent tenancy (Option A: parents.club_id)
-- Superseded as the prepared migration by:
--   supabase/migrations/20261216220000_parents_club_id_v1.sql
-- This file stays commented and is not an apply path.
-- =============================================================================
-- Location: docs/migrations/ (NOT under supabase/migrations/).
-- CI / supabase CLI do NOT auto-apply this file.
-- Owner must review docs/migrations/members-import-1-4-parent-tenancy.md first.
-- Do not run against production without explicit approval.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Forward (commented)
-- -----------------------------------------------------------------------------

-- begin;

-- -- 1) Add nullable club_id
-- alter table public.parents
--   add column if not exists club_id uuid references public.club(id) on delete restrict;

-- -- 2) Backfill single-club parents only
-- update public.parents p
-- set club_id = sub.club_id
-- from (
--   select mp.parent_id, min(m.club_id) as club_id
--   from public.members_parents mp
--   join public.members m on m.id = mp.member_id
--   group by mp.parent_id
--   having count(distinct m.club_id) = 1
-- ) as sub
-- where p.id = sub.parent_id
--   and p.club_id is null;

-- -- 3) Multi-club parents: STOP and run a split script (duplicate parent per club,
-- --    remount members_parents). Do not assign a single club_id silently.
-- -- select mp.parent_id, array_agg(distinct m.club_id)
-- -- from public.members_parents mp
-- -- join public.members m on m.id = mp.member_id
-- -- group by mp.parent_id
-- -- having count(distinct m.club_id) > 1;

-- -- 4) Orphans (no links): resolve manually before NOT NULL
-- -- select p.id
-- -- from public.parents p
-- -- left join public.members_parents mp on mp.parent_id = p.id
-- -- where mp.parent_id is null
-- --   and p.club_id is null;

-- -- 5) Enforce NOT NULL only after backfill + multi-club split + orphan triage
-- -- alter table public.parents
-- --   alter column club_id set not null;

-- -- 6) Index for club-scoped lookups
-- -- create index if not exists idx_parents_club_id on public.parents (club_id);

-- -- 7) OPTIONAL product decision: club-scoped unique email (exclude blanks)
-- -- create unique index if not exists idx_parents_club_email_unique
-- --   on public.parents (club_id, email)
-- --   where email is not null and btrim(email) <> '';

-- -- 8) RLS posture: keep enabled + ZERO policies (do not add USING (true))
-- -- alter table public.parents enable row level security;
-- -- -- intentionally no create policy …

-- -- 9) Optional defensive trigger: members_parents must not cross clubs
-- -- create or replace function public.members_parents_same_club_check()
-- -- returns trigger
-- -- language plpgsql
-- -- as $$
-- -- declare
-- --   member_club uuid;
-- --   parent_club uuid;
-- -- begin
-- --   select club_id into member_club from public.members where id = new.member_id;
-- --   select club_id into parent_club from public.parents where id = new.parent_id;
-- --   if member_club is null or parent_club is null or member_club <> parent_club then
-- --     raise exception 'members_parents cross-club link rejected';
-- --   end if;
-- --   return new;
-- -- end;
-- -- $$;
-- --
-- -- drop trigger if exists trg_members_parents_same_club on public.members_parents;
-- -- create trigger trg_members_parents_same_club
-- --   before insert or update on public.members_parents
-- --   for each row execute function public.members_parents_same_club_check();

-- commit;

-- -----------------------------------------------------------------------------
-- Rollback (commented) — owner-applied only after app writers no longer need club_id
-- -----------------------------------------------------------------------------

-- begin;
-- drop trigger if exists trg_members_parents_same_club on public.members_parents;
-- drop function if exists public.members_parents_same_club_check();
-- drop index if exists public.idx_parents_club_email_unique;
-- drop index if exists public.idx_parents_club_id;
-- alter table public.parents drop column if exists club_id;
-- commit;
