-- Members Schema Extension 1.1 — identity / contact fields (ADDITIVE ONLY)
--
-- IMPORTANT:
-- This migration is NOT applied by the agent and MUST NOT be auto-applied to
-- production. Owner applies explicitly after backup + approval.
--
-- Adds nullable text columns for Import 1.1 preparation:
--   external_code, oib, gender, address
--
-- Does NOT:
--   - backfill existing rows
--   - add NOT NULL
--   - change id / club_id
--   - change RLS policies or GRANTs
--   - create Auth users
--
-- OIB is text so leading zeros are preserved. Empty OIB stays NULL
-- (foreign members / unknown). Checksum validation remains application-side
-- (see app/dashboard/members/import/_lib/oib.ts), matching club.oib practice.
--
-- Partial unique indexes enforce club-scoped uniqueness only when a non-blank
-- value is present. Empty strings are excluded via btrim; application code
-- should normalize blanks to NULL rather than storing ''.

begin;

alter table public.members
  add column if not exists external_code text,
  add column if not exists oib text,
  add column if not exists gender text,
  add column if not exists address text;

-- Optional format guard (null-safe). Does not enforce checksum.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'members_oib_digits_chk'
      and conrelid = 'public.members'::regclass
  ) then
    alter table public.members
      add constraint members_oib_digits_chk
      check (oib is null or oib ~ '^\d{11}$');
  end if;
end
$$;

-- Club-scoped uniqueness for non-blank identifiers only.
create unique index if not exists members_club_external_code_uidx
  on public.members (club_id, external_code)
  where external_code is not null
    and length(btrim(external_code)) > 0;

create unique index if not exists members_club_oib_uidx
  on public.members (club_id, oib)
  where oib is not null
    and length(btrim(oib)) > 0;

commit;

-- ---------------------------------------------------------------------------
-- Locking / deployment notes (review only)
-- ---------------------------------------------------------------------------
-- - ADD COLUMN ... NULL on PostgreSQL rewrites are not required for plain
--   nullable text adds on modern PG; expect brief AccessExclusiveLock for
--   catalog updates. Prefer a low-traffic window for large tables.
-- - CREATE UNIQUE INDEX (non-CONCURRENT) takes a ShareLock / blocks writes
--   while building. CREATE INDEX CONCURRENTLY cannot run inside a transaction
--   block; this migration uses a single transaction for atomicity. If table
--   size warrants, owner may split index creation to CONCURRENTLY outside
--   this transaction in a follow-up maintenance window.
-- - Pre-apply: verify no duplicate (club_id, btrim(oib)) or
--   (club_id, btrim(external_code)) among non-blank values, or index create
--   will fail. Existing production rows are all NULL for these columns
--   (columns absent today), so first apply should not conflict.
--
-- Rollback (manual, owner-only; destructive of column data):
--   drop index if exists public.members_club_oib_uidx;
--   drop index if exists public.members_club_external_code_uidx;
--   alter table public.members drop constraint if exists members_oib_digits_chk;
--   alter table public.members
--     drop column if exists address,
--     drop column if exists gender,
--     drop column if exists oib,
--     drop column if exists external_code;
