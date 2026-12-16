# Parent create-and-link v1

State: **prepared for separate review**. Not applied. Not called by the application.

File: `docs/migrations/parents-create-and-link-v1-draft.sql`

This draft is intentionally outside `supabase/migrations`. CI quarantines that directory and does not execute drafts in `docs/migrations`. Vercel deploys the application only.

## Why this is separate

Creating a parent and linking that parent to a member is two writes. The Supabase client used by server actions has no multi-statement transaction. Doing the writes one after another can leave a parent contact with no link.

`public.create_parent_contact_and_link` performs both writes in one function. A failed link raises, and PostgreSQL rolls back the parent insert because the function has no exception handler. The club stored on the parent is the member's club, after `p_club_id` matches that member.

The application action `createParentAndLink` validates the manager, the write gate, the schema, and the form, then returns without writing. `PARENT_MANAGEMENT_WRITES_ENABLED` stays unset. The exact string `true` is the only value that would enable other parent edits, and this pull request does not set it.

## Not included

- No Auth user, profile, password, invitation, or email
- No change to Members Import or Migration B
- No new RLS policy
- No automatic merge of parents who share an email
- No idempotency key. A later approved call can create a second contact, because email is not identity. Until the action is wired to this function, a retry writes nothing

## Before any future apply

1. Apply and verify `20261216220000_parents_club_id_v1.sql` separately. This function expects `parents.club_id`.
2. Re-read this draft and run `scripts/parents-create-and-link-isolated-check.sh` on a disposable local database.
3. Owner approval to apply this function is a different decision from merging the application pull request.

## Rollback, only before real parent contacts depend on it

```sql
drop function if exists public.create_parent_contact_and_link(
  uuid, bigint, text, text, text, text, text
);
```
