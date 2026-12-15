-- =============================================================================
-- Members Import 1.6/1.7 — CI applies the production DRAFT RPC SQL
-- =============================================================================
-- This file no longer embeds a divergent harness. Isolated CI applies:
--   docs/migrations/members-import-1-6-bulk-rpc-draft.sql
-- via scripts/ci-members-import-1-6-isolated.sh after 00_synthetic_schema.sql.
--
-- Prerequisites provided by 00_synthetic_schema.sql:
--   - extensions.digest (pgcrypto wrapper)
--   - private.can_manage_club / current_profile_* / auth.uid stubs
--   - members_email_key + family_contact_email + partial uniques
--   - anon / authenticated / service_role roles
--
-- NOT for supabase/migrations. NEVER point at production.
-- =============================================================================

\set ON_ERROR_STOP on

\echo 'CI harness: production draft is applied by ci-members-import-1-6-isolated.sh'
select 1;
