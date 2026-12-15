# Members Import — Agent interfaces

## Current milestone: Import 1.3 Duplicate Transparency

Base: `main` @ `1db2eb9`. Branch: `cursor/members-import-1-3-transparency-0a5b`.

See `IMPORT_1_3_INTERFACE.md` for MatchEvidence contracts and ownership.

| Agent | Owns |
|------|------|
| 1 Evidence | `duplicates.ts`, `match-evidence.ts`, duplicate tests |
| 2 UI | `ImportPreviewStep.tsx`, `DuplicateEvidencePanel.tsx`, UI contracts |
| 3 Report | `duplicate-report.ts`, `DuplicateReportDownload.tsx`, report tests |
| 4 Lead | `pipeline.ts` wiring, wizard download hook, PR / CI |

## Hard rules

- No production writes (`IMPORT_PRODUCTION_WRITES_ENABLED = false`).
- No migrations / RLS / auth / email.
- No real PII in fixtures, logs, or commits.
- Never auto-merge / auto-update members; plannedAction stays review/skip.
- Club isolation via manager-only `loadImportExistingMembers`.

## Pipeline

parse → map → validate → duplicates (+ transparency) → parent plan → preview UI (+ evidence panel + XLSX report) → execute(dry_run)
