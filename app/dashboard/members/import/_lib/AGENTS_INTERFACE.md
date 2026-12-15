# Members Import 1.0 — Agent interfaces

Base: `main` @ `71afc1e`. Branch: `cursor/members-import-1-0-0a5b`.

## Shared types

`app/dashboard/members/import/_lib/types.ts` — do not diverge without coordination.

## File ownership

| Agent | Owns (create/edit) |
|------|---------------------|
| 1 Parse/map | `parse.ts`, `parse-csv.ts`, `column-mapping.ts`, `name-split.ts`, parse tests, fixtures |
| 2 Duplicates | `duplicates.ts` + tests |
| 3 Validate | `validate.ts`, `oib.ts`, `phone.ts`, `gender.ts`, `dates.ts` + tests |
| 4 Parents | `parents.ts` + tests |
| 5 UI | `import/_components/**`, `import/page.tsx`, link from Members page (minimal) |
| 6 Execute | `execute.ts`, `import-actions.ts` (server) + tests |
| 7 Lead | Integration, Members page CTA, package.json, PR |

## Hard rules

- No production writes (`IMPORT_PRODUCTION_WRITES_ENABLED = false`).
- No migrations / RLS / auth / email.
- No real PII in fixtures, logs, or commits. Reference workbook not in workspace — synthetic only.
- Schema cannot store: external_code, oib, gender, address — keep on ImportRow as `schemaUnsupported`.
- Update-existing: unavailable (`update_existing_unavailable`).
- Parents: no Auth users, no invites; defer ambiguous linking to review.

## Pipeline

parse → map → validate → duplicates → parent plan → preview UI → execute(dry_run)
