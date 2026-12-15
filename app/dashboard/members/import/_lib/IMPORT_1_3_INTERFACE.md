# Members Import 1.3 — Duplicate Transparency

Base: `main` @ `1db2eb9`. Branch: `cursor/members-import-1-3-transparency-0a5b`.

## Goal

Make every duplicate / possible-match classification explainable, traceable, and actionable — without enabling production import writes.

## Hard rules (all agents)

- `IMPORT_PRODUCTION_WRITES_ENABLED = false` (do not flip).
- No migrations / RLS / grants / auth / Resend / DNS / Vercel config.
- No member/parent persistence; dry-run only.
- No real PII in fixtures, commits, or logs. Mask OIB everywhere (`maskOib`).
- Club isolation unchanged — roster already club-scoped via `loadImportExistingMembers`.
- Preserve duplicate safety: shared email alone ≠ exact; name alone ≠ definitive; never auto-merge/update.
- Do not auto-select duplicate rows (selection rules unchanged).

## File ownership

| Agent | Owns |
|------|------|
| 1 Explainable matching | `duplicates.ts`, `match-evidence.ts` (new), types extensions in `types.ts`, `duplicates.test.ts`, evidence unit tests |
| 2 Review UI | `ImportPreviewStep.tsx`, `DuplicateEvidencePanel.tsx` (new), `import-ui.contract.test.ts`; minimal `ImportWizard.tsx` wiring only if needed |
| 3 Duplicate report | `duplicate-report.ts` (new) + tests; optional `DuplicateReportDownload.tsx` |
| 4 Integration | Pipeline wiring, AGENTS_INTERFACE.md update, PR, CI/Bugbot/Preview |

Agents 2–3 must consume Agent 1’s evidence shape; do not re-derive match logic in the UI/report.

## Shared types (lock before coding)

Add to `types.ts` (Agent 1 may extend; others import only):

```ts
/** Stable reason codes — UI/report map these to copy; never invent new codes in UI. */
export type MatchReasonCode =
  | "SAME_OIB"
  | "SAME_EXTERNAL_CODE"
  | "SAME_NAME_DOB"
  | "CONFLICTING_IDENTITY"
  | "WITHIN_FILE_DUPLICATE"
  | "EXISTING_DATABASE_MATCH"
  | "SOFT_EMAIL"
  | "SOFT_PHONE";

export type MatchSourceKind = "within_file" | "existing_member";

export type MatchStrength =
  | "strong_identifier"
  | "possible_match"
  | "conflicting_information";

export type SuggestedDuplicateAction =
  | "review_existing"
  | "skip"
  | "manual_verification_required"
  | "import_as_new";

export type MatchEvidence = {
  reasonCodes: MatchReasonCode[];
  /** Primary reason for display (first strong, else first). */
  primaryReason: MatchReasonCode;
  sourceKind: MatchSourceKind;
  /** 1-based Excel/CSV source row when within_file; null for DB. */
  matchingRowNumber: number | null;
  /** Safe opaque ref for DB matches — never cross-club; prefer "club member #<id>". */
  matchingMemberRef: string | null;
  strength: MatchStrength;
  suggestedAction: SuggestedDuplicateAction;
  /** Short human explanation (no full OIB, no extra PII). */
  summary: string;
};

export type DuplicateTransparency = {
  classification: DuplicateClass;
  evidences: MatchEvidence[];
  /** Best evidence for the row (or null when NEW with no matches). */
  primary: MatchEvidence | null;
};
```

Extend `ExistingMemberMatch` / classification output so each match carries structured codes **in addition to** legacy `matchReasons: string[]` (keep strings for regression).

Extend `ImportRow`:

```ts
duplicateTransparency?: DuplicateTransparency; // always set by pipeline after 1.3
```

Legacy `matchReasons` string tokens remain for tests:

| Legacy token | Reason code |
|--------------|-------------|
| `oib` | `SAME_OIB` + `EXISTING_DATABASE_MATCH` |
| `external_code` | `SAME_EXTERNAL_CODE` + `EXISTING_DATABASE_MATCH` |
| `name` + `date_of_birth` (exact) | `SAME_NAME_DOB` |
| `oib_conflict` / `external_code_conflict` | `CONFLICTING_IDENTITY` |
| `within_file_oib` / `within_file_external_code` / `within_file_name_dob` | `WITHIN_FILE_DUPLICATE` (+ specific SAME_* as appropriate) |
| `email` / `phone` | `SOFT_EMAIL` / `SOFT_PHONE` (never alone as strong) |

## Classification ↔ strength mapping

| DuplicateClass | Strength guidance |
|----------------|-------------------|
| `EXACT_MATCH` | `strong_identifier` (OIB / external_code / single name+DOB exact) |
| `POSSIBLE_DUPLICATE` | `possible_match` (soft or within-file without stronger DB exact) |
| `NEEDS_REVIEW` | `conflicting_information` when identity conflict; else `possible_match` |
| `INVALID` | not a duplicate strength — UI shows invalid; report category `invalid` |
| `NEW` | no evidence / empty — report category `new_candidate` |

Do **not** present soft email/phone as confirmed identity.

## Agent 1 deliverables

1. Emit `MatchEvidence` for every match produced by `classifyDuplicate` / `classifyImportRows`.
2. Attach `DuplicateTransparency` on each `DuplicateClassification` (extend return type).
3. Preserve existing class / plannedAction / selection behaviour.
4. Tests for scenarios 1–10 listed in the task (synthetic only), asserting reason codes + strength.

## Agent 2 deliverables

1. Expandable panel per flagged row (duplicates + NEEDS_REVIEW): reason, source, matching row/ref, strength, suggested action, recommendation copy.
2. Mask OIB; no unnecessary PII; accessible expand/collapse (button + keyboard).
3. Include NEEDS_REVIEW in Duplicates filter (or dedicated Review filter — prefer include in Duplicates + keep status label).
4. Desktop + mobile; ABASA `ModuleShell` / `ui` tokens.
5. Download control hooks into Agent 3 exporter (or mounts `DuplicateReportDownload`).

## Agent 3 deliverables

1. `buildDuplicateReviewReport(rows: ImportRow[]): Promise<Uint8Array>` via `exceljs`.
2. Columns: source row, display name, classification, match reason(s), match source, matching row/ref, suggested action, review status (`selected` / `skipped`).
3. Summary sheet: totals for confirmed / possible / conflicting / invalid / new — **mutually exclusive primary category** per row (document mapping); note if secondary within-file also present as a flag column, do not double-count in summary totals.
4. Formula injection defence (prefix `'` / sanitize leading `=+-@`).
5. No full OIB; no extra contacts beyond display name; no credentials.

### Summary category (exactly one per row)

| Category | Rule |
|----------|------|
| `confirmed_match` | `EXACT_MATCH` |
| `possible_match` | `POSSIBLE_DUPLICATE` |
| `conflicting_identity` | `NEEDS_REVIEW` |
| `invalid` | `INVALID` |
| `new_candidate` | `NEW` |

## Pipeline wiring (Agent 4)

- `buildImportRows` / `classifyImportRows` copy `duplicateTransparency` onto `ImportRow`.
- Confirm `IMPORT_PRODUCTION_WRITES_ENABLED === false`.
- Update this file + `AGENTS_INTERFACE.md` when integrated.

## Out of scope

Production write enablement, real workbook commit, auto-merge, auto-update, parent Auth, emails.
