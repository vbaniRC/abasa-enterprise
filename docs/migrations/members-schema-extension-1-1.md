# Members Schema Extension 1.1

Additive nullable identity / contact columns on `public.members`, plus club-scoped partial unique indexes for non-blank `external_code` and `oib`.

## Migration

- File: `supabase/migrations/20261215140000_members_identity_fields_v1.sql`
- Dump mirror: `schema.sql` (`public.members` columns + indexes)
- Contract: `app/dashboard/_lib/members-schema-extension-1-1-contract.test.ts`

**Do not auto-apply to production.** Repo CI (`.github/workflows/rls-security-tests.yml`) runs isolated local Supabase checks only: no production credentials, no `supabase db push` / deploy jobs. Owner reviews SQL and applies manually (e.g. Supabase SQL Editor) after approval.

## Columns (all `text NULL`)

| Column | Notes |
| --- | --- |
| `external_code` | Club-scoped external member code |
| `oib` | Croatian OIB as **text** (never numeric) so leading zeros survive |
| `gender` | Free-text; app may constrain values |
| `address` | Free-text postal / street address |

No backfill. No `NOT NULL`. No change to `id`, `club_id`, RLS, or grants.

## Partial unique indexes

```sql
create unique index if not exists idx_members_club_external_code_unique
  on public.members (club_id, external_code)
  where external_code is not null and btrim(external_code) <> '';

create unique index if not exists idx_members_club_oib_unique
  on public.members (club_id, oib)
  where oib is not null and btrim(oib) <> '';
```

### Empty string vs NULL

- Indexes **exclude** `NULL` and blank (`btrim(col) = ''`) values.
- Duplicate empty strings `''` therefore **do not** violate uniqueness.
- **Application must normalize** empty / whitespace-only inputs to `NULL` before insert/update so uniqueness is actually enforced for real codes.

## OIB validation

- No database `CHECK` for digit length or MOD 11 checksum (same posture as `public.club.oib` / `public.coaches.oib`).
- Optional future constraint: `CHECK (oib is null or oib ~ '^[0-9]{11}$')` (null-safe format only).
- Checksum validation remains application-side (`app/dashboard/members/import/_lib/oib.ts`).

## Locking / `CONCURRENTLY`

| Step | Lock behaviour |
| --- | --- |
| `ADD COLUMN … NULL` | Brief `ACCESS EXCLUSIVE` on PG for nullable adds without defaults/table rewrite |
| `CREATE UNIQUE INDEX` (non-concurrent) | Blocks concurrent writes on `public.members` while the index builds |

`CREATE INDEX CONCURRENTLY` **cannot** run inside a transaction. Supabase migration runners typically wrap migrations in a transaction, so this migration uses non-concurrent `CREATE UNIQUE INDEX IF NOT EXISTS`. Prefer a low-traffic window if `members` is large. Do not flip to `CONCURRENTLY` inside the transactional migration file without splitting the apply path.

## Assumptions

- Existing production `members` rows remain valid with new columns `NULL`.
- App writers (import / forms) will store `NULL` for empty `external_code` / `oib`.
- Uniqueness is per `club_id`, not global.
- RLS / grants for `public.members` stay as today (zero policies; service_role + app club checks).

## Rollback

Review-only rollback (owner-applied; not shipped as an auto-migration):

```sql
drop index if exists public.idx_members_club_external_code_unique;
drop index if exists public.idx_members_club_oib_unique;

alter table public.members drop column if exists external_code;
alter table public.members drop column if exists oib;
alter table public.members drop column if exists gender;
alter table public.members drop column if exists address;
```

Dropping columns discards any data written into them after apply. Prefer forward-fix over rollback in production once writers depend on the columns.
