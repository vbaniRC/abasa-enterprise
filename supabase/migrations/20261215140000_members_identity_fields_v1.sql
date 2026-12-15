-- Members Schema Extension 1.1 — identity / contact fields on public.members
--
-- READ-REVIEW before applying in Supabase SQL Editor.
-- DO NOT auto-apply to production from CI or this agent. Owner applies after review.
--
-- Additive only:
--   - ADD COLUMN IF NOT EXISTS (nullable text; no NOT NULL; no defaults; no backfill)
--   - Partial UNIQUE indexes excluding NULL and blank (btrim = '') values
-- Preserves existing rows. Does not touch id, club_id, RLS, grants, or policies.
--
-- Empty string vs NULL:
--   Partial unique indexes exclude rows where the column IS NULL OR btrim(col) = ''.
--   Therefore multiple '' values do NOT conflict. Application code SHOULD normalize
--   empty / whitespace-only inputs to NULL before write so uniqueness is meaningful.
--
-- OIB:
--   Stored as text (never numeric) so leading zeros are preserved.
--   Optional format CHECK (11 digits) is intentionally omitted here to match
--   public.club.oib / public.coaches.oib (no DB format constraint).
--   Format + MOD 11 checksum validation stays application-side
--   (see app/dashboard/members/import/_lib/oib.ts).
--
-- Locking / CONCURRENTLY:
--   CREATE INDEX CONCURRENTLY cannot run inside a transaction block. Supabase
--   migration runners typically wrap statements in a transaction, so this file
--   uses non-concurrent CREATE UNIQUE INDEX IF NOT EXISTS.
--   Locking risk notes:
--     - ADD COLUMN … NULL on PostgreSQL acquires ACCESS EXCLUSIVE briefly but
--       for nullable adds without defaults/rewrites the catalog update is short.
--     - CREATE UNIQUE INDEX (non-concurrent) locks writes (ShareLock / blocks
--       concurrent writes) on public.members for the duration of the build.
--   Prefer a maintenance window or low-traffic apply for the index step if the
--   members table is large. Do not switch to CONCURRENTLY inside this migration
--   file without splitting out of the transactional migration runner.

-- ---------------------------------------------------------------------------
-- Columns (nullable text; additive; idempotent)
-- ---------------------------------------------------------------------------
alter table public.members
  add column if not exists external_code text null;

alter table public.members
  add column if not exists oib text null;

alter table public.members
  add column if not exists gender text null;

alter table public.members
  add column if not exists address text null;

comment on column public.members.external_code is
  'Optional club-scoped external member code. Store NULL for empty; uniqueness enforced only when non-blank.';

comment on column public.members.oib is
  'Optional Croatian OIB as text (preserve leading zeros). Checksum validation is application-side, same as club.oib.';

comment on column public.members.gender is
  'Optional gender label as free text. Application may constrain allowed values.';

comment on column public.members.address is
  'Optional postal / street address as free text.';

-- ---------------------------------------------------------------------------
-- Partial unique indexes (club-scoped; exclude NULL and blank)
-- Non-concurrent: see locking notes in header.
-- ---------------------------------------------------------------------------
create unique index if not exists idx_members_club_external_code_unique
  on public.members (club_id, external_code)
  where external_code is not null and btrim(external_code) <> '';

create unique index if not exists idx_members_club_oib_unique
  on public.members (club_id, oib)
  where oib is not null and btrim(oib) <> '';
