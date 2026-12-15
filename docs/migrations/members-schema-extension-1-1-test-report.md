# Members Schema Extension 1.1 — Agent 3 test report

Synthetic data only. No production SQL apply. No import writes enabled.

## Scope under test

- Four additive `public.members` fields: `external_code`, `oib`, `gender`, `address`
- Partial unique indexes `(club_id, oib)` / `(club_id, external_code)` for non-blank values
- App gates: `MEMBERS_IDENTITY_COLUMNS_ENABLED=false`, `IMPORT_PRODUCTION_WRITES_ENABLED=false`
- OIB helpers in `app/dashboard/members/import/_lib/oib.ts`

## What was run

| Check | Command / artifact | Result |
| --- | --- | --- |
| Contract / unit suite | `npx --yes tsx app/dashboard/members/_lib/members-schema-extension-1-1.contract.test.ts` | **PASS** |
| Existing OIB helpers | `npx --yes tsx app/dashboard/members/import/_lib/oib.test.ts` | **PASS** |
| Import validate | `npx --yes tsx app/dashboard/members/import/_lib/validate.test.ts` | **PASS** |
| Gender preview gate | `npx --yes tsx app/dashboard/members/import/_lib/gender.test.ts` | **PASS** |
| Execute write gate | `npx --yes tsx app/dashboard/members/import/_lib/execute.test.ts` | **PASS** |
| Isolated migration apply (ambient Cloud Agent env still has production Supabase URL) | `./scripts/members-identity-fields-isolated-migration-check.sh` | **FAIL (expected)** `refused_production_host_grvomwpejsgokxcandkr` |
| Isolated migration apply (production Supabase env vars unset; local Postgres via `sudo -u postgres`) | same script with `-u NEXT_PUBLIC_SUPABASE_URL` etc. | **PASS** |
| Docker / supabase CLI local stack | — | **NOT RUN** (Docker CLI unavailable in this environment) |

## Contract coverage (tsx / node assert)

- Existing members / CRUD without new fields remain valid (`types/supabase` Row omits columns; createMember payload legacy-only; MemberForm unbound)
- Valid OIB (text, 11 digits) via `validateOib` / `oibChecksumValid`
- Leading-zero OIB preserved as string (`00000000001`)
- Invalid OIB rejected (format / checksum / validateMappedRow `oib_malformed`)
- Empty/null OIB allowed (foreign members) — info severity, not error
- `MEMBERS_IDENTITY_COLUMNS_ENABLED=false` → `SCHEMA_UNSUPPORTED_FIELDS` still lists all four fields
- `IMPORT_PRODUCTION_WRITES_ENABLED` remains `false`
- Migration SQL asserts partial unique index predicates: same-club duplicates blocked by `(club_id, …)` uniqueness; cross-club duplicates allowed by design (no global unique)

## Isolated DB proof (local Postgres)

Script: `scripts/members-identity-fields-isolated-migration-check.sh`

Proven on a temp database (not production):

1. Applies `supabase/migrations/20261215140000_members_identity_fields_v1.sql`
2. Inserts synthetic cross-club rows sharing the same `oib` / `external_code` → allowed
3. Same-club duplicate `oib` / `external_code` → unique violation
4. Non-11-digit `oib` → check constraint violation
5. Leading-zero `oib` round-trips as text `00000000001`
6. Hard refuse when any connection-related env contains `grvomwpejsgokxcandkr`

## Explicit non-goals (this agent)

- Did not change member CRUD to select/write the new columns
- Did not flip `MEMBERS_IDENTITY_COLUMNS_ENABLED`
- Did not enable `IMPORT_PRODUCTION_WRITES_ENABLED`
- Did not apply the migration to production or sandbox Supabase hosts

## How to re-run

```bash
npx --yes tsx app/dashboard/members/_lib/members-schema-extension-1-1.contract.test.ts

# Expect refuse when production Supabase URL is present in env:
./scripts/members-identity-fields-isolated-migration-check.sh

# Local-only apply (no production URL in env):
env -u NEXT_PUBLIC_SUPABASE_URL -u SUPABASE_SERVICE_ROLE_KEY -u NEXT_PUBLIC_SUPABASE_ANON_KEY \
  ./scripts/members-identity-fields-isolated-migration-check.sh
```
