# Members Schema Extension 1.1 — application compatibility

## Goal

Keep code on `main` compatible with **current production** `public.members`
(no `external_code`, `oib`, `gender`, or `address`) until the owner explicitly
applies the schema migration.

## Staged rollout

1. **Migration first (owner-applied)**  
   Add the four optional columns on production. App code must still not require
   or write them until step 2.

2. **Enable the app gate**  
   Flip `MEMBERS_IDENTITY_COLUMNS_ENABLED` to `true` in
   `app/dashboard/members/_lib/schema-extension.ts` in a dedicated follow-up PR.
   That single constant drives:
   - `SCHEMA_UNSUPPORTED_FIELDS` (import preview / validate)
   - `mapGender(...).schemaUnsupported`
   - execute idempotency messaging about `oib` / `external_code`

3. **Form fields + import persistence**  
   Only after the flag is on: extend MemberForm / createMember / updateMember /
   getMembers selects, regenerate `types/supabase.ts`, and (separately) consider
   `IMPORT_PRODUCTION_WRITES_ENABLED` for import writes.

## Compatibility guarantees (while flag is false)

- No member CRUD query selects, inserts, or updates the four new columns.
- `IMPORT_PRODUCTION_WRITES_ENABLED` stays `false` (independent write kill-switch).
- New fields are never mandatory in forms.
- Import still parses/previews identity fields but marks them `schemaUnsupported`.
- Types for the new columns are intentionally not regenerated in this PR.

## Related constant

```ts
// app/dashboard/members/_lib/schema-extension.ts
export const MEMBERS_IDENTITY_COLUMNS_ENABLED = false;
```
