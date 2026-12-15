-- =============================================================================
-- Members Import 1.6 — DRAFT ONLY — DO NOT APPLY
-- =============================================================================
-- File: docs/migrations/members-import-1-6-family-contact-email-draft.sql
-- Status: Owner review draft. Not a checked-in supabase/migrations apply path.
-- Gate: IMPORT_PRODUCTION_WRITES_ENABLED remains false until a future milestone.
--
-- Purpose
-- -------
-- Add a nullable, NON-UNIQUE family / shared contact email column on
-- public.members so first-live member import can store sibling-shared contact
-- addresses without colliding with production members_email_key (global unique
-- on members.email).
--
-- Confirmed production fact
-- -------------------------
-- members_email_key EXISTS (owner-confirmed) — global UNIQUE on members.email.
-- Club-scoped unique email does NOT solve siblings sharing one contact.
-- This draft does NOT drop members_email_key.
--
-- App disposition (Import 1.6 Agent 1)
-- -----------------------------------
-- - unique-in-batch email → members.email (disposition=member_email)
-- - shared-in-batch email → members.family_contact_email; members.email null
--   explicitly with reporting (disposition=family_contact) — never silent NULL
-- - empty → none; ambiguous → review (neither column auto-assigned)
--
-- Hard rules
-- ----------
-- - DO NOT APPLY TO PRODUCTION without owner approval.
-- - DO NOT drop members_email_key in this change.
-- - DO NOT add a UNIQUE constraint on family_contact_email.
-- - DO NOT silently NULL members.email to bypass uniqueness.
-- - First live import is MEMBERS ONLY — no parent create/link, no Auth users,
--   no invitation / registration emails.
-- - createMember Auth path is untouched and still uses members.email.
--
-- Existing-data impact
-- --------------------
-- - ADD COLUMN … NULL is additive; existing rows get family_contact_email = NULL.
-- - No backfill. No rewrite of members.email.
-- - Existing rows that already share contact-only addresses on members.email
--   (if any survived uniqueness) are out of scope; this column is for import
--   going forward.
--
-- Auth implications
-- -----------------
-- - createMember / resolveProfileUserId continue to use members.email only.
-- - Bulk import must NOT call createMember; family_contact_email is not an
--   Auth login identity and must not trigger invites.
-- - Rows with disposition=family_contact intentionally leave members.email
--   null — they are not Auth-eligible via the createMember path.
--
-- Rollback (owner-applied; review only)
-- -------------------------------------
--   alter table public.members drop column if exists family_contact_email;
-- App must stop writing family_contact_email before rollback.
--
-- App changes required before enablement
-- --------------------------------------
-- - Import disposition classifier + persist payload fields (Agent 1).
-- - Atomic bulk RPC must insert family_contact_email when present (Agent 2).
-- - Owner-applied column migration (this file, after approval).
-- - IMPORT_PRODUCTION_WRITES_ENABLED stays false until owner enablement.
--
-- DO NOT APPLY TO PRODUCTION. Owner reviews and applies manually if approved.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Additive nullable family contact email (NO unique constraint)
-- -----------------------------------------------------------------------------
alter table public.members
  add column if not exists family_contact_email text null;

comment on column public.members.family_contact_email is
  'Import 1.6 — non-unique shared / family contact email. Not Auth identity. '
  'members.email remains globally unique via members_email_key when present.';

-- Explicitly do NOT:
--   create unique index … on public.members (family_contact_email);
--   alter table public.members drop constraint members_email_key;
-- Those would violate Import 1.6 hard rules.

-- -----------------------------------------------------------------------------
-- End of draft — DO NOT APPLY
-- -----------------------------------------------------------------------------
