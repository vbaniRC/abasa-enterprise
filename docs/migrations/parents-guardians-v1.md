# Parents & Guardians v1

State: **prepared for separate review**. Not applied. CI and Vercel do not run this file.

Migration: `supabase/migrations/20261223110000_parents_guardians_v1.sql`

## What it prepares

- `parents.updated_at` and nullable `parents.identity_id`
- unused `parent_identities` table for a future verified global identity
- `parent_relationship_rules` with a default maximum of 2 active parents per child
- `parent_relationship_audit`
- `parent_import_batches` with a club-scoped idempotency key
- trigger that enforces the configurable active-parent limit
- `create_parent_contact_and_link` for one transactional create and link

Version 1.0 does not write `identity_id` and does not merge parents across clubs.

## Prerequisites

1. Apply and verify `20261216220000_parents_club_id_v1.sql` separately.
2. Review this migration on a disposable database.
3. Owner approval is required before any production apply.
4. `PARENT_MANAGEMENT_WRITES_ENABLED` stays unset until a separate owner decision.

## Rollback

Use the rollback statements at the end of the migration file. Do not roll back after real parent contacts or links depend on the new objects without a data review.

## Application behavior before apply

Parent directory reads still depend on `parents.club_id`. Create-and-link stays closed until the reviewed function exists. Import preview and dry run can plan from club-scoped reads. Import confirmation stays closed until the import batch table and write gate are both available.
