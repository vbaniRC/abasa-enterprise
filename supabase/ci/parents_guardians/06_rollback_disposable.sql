-- DISPOSABLE ISOLATED DATABASE ONLY.
-- Never run against production or a shared database.
-- The runner must revalidate a loopback ISOLATED_SUPABASE_DB_URL before this file.
-- Mirrors the commented rollback order in
-- supabase/migrations/20261223110000_parents_guardians_v1.sql.
-- This CI file does not change the reviewed production rollback comments.

drop function if exists public.apply_parent_import_batch(uuid, text, uuid, jsonb);
drop function if exists public.create_parent_contact_and_link(uuid, bigint, text, text, text, text, text);
drop trigger if exists trg_members_parents_active_limit on public.members_parents;
drop trigger if exists trg_members_parents_keys_immutable on public.members_parents;
drop trigger if exists trg_parents_updated_at on public.parents;
drop function if exists public.enforce_members_parents_active_limit();
drop function if exists public.enforce_members_parents_keys_immutable();
drop function if exists public.touch_parents_updated_at();
drop function if exists public.max_active_parents_for_club(uuid);
drop table if exists public.parent_import_batches;
drop table if exists public.parent_relationship_audit;
drop table if exists public.parent_relationship_rules;
alter table public.members_parents drop column if exists updated_at;
alter table public.parents drop column if exists identity_id;
alter table public.parents drop column if exists updated_at;
drop table if exists public.parent_identities;
