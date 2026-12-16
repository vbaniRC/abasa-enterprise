/**
 * Members Import 1.6 — UI pipeline composing parse → validate → duplicates
 * (with MatchEvidence transparency) → email disposition → parents → dry-run.
 *
 * Production writes remain gated off (executeMemberImport dry-run only).
 */

import {
  applyColumnMapping,
  suggestColumnMapping,
} from "./column-mapping";
import {
  classifyImportRows as classifyDuplicateRows,
  type ExistingMemberCandidate,
} from "./duplicates";
import {
  classifyEmailDispositions,
  emailDispositionIssues,
  toRowEmailDisposition,
} from "./email-disposition";
import { planParentImport } from "./parents";
import {
  parseImportFile as parseImportBuffer,
  isAllowedImportMime,
} from "./parse";
import {
  defaultImportRowSelected,
  isMemberImportRowEligible,
} from "./selection";
import {
  SCHEMA_UNSUPPORTED_FIELDS,
  type ColumnMapping,
  type ImportPreviewSummary,
  type ImportRow,
  type ImportTargetField,
  type MappedImportValues,
  type ParsedImportSheet,
  type ValidationIssue,
} from "./types";
import { validateMappedRow } from "./validate";

const TARGET_FIELDS: ImportTargetField[] = [
  "external_code",
  "first_name",
  "last_name",
  "parent_names_raw",
  "date_of_birth",
  "gender",
  "oib",
  "phone",
  "address",
  "email",
  "active",
  "skip",
];

export function importTargetFieldLabels(): Array<{
  field: ImportTargetField;
  label: string;
}> {
  return [
    { field: "external_code", label: "External code (preview only)" },
    { field: "last_name", label: "Last name" },
    { field: "first_name", label: "First name" },
    { field: "parent_names_raw", label: "Parent names (raw)" },
    { field: "date_of_birth", label: "Date of birth" },
    { field: "gender", label: "Gender (preview only)" },
    { field: "oib", label: "OIB (preview only)" },
    { field: "phone", label: "Phone" },
    { field: "address", label: "Address (preview only)" },
    { field: "email", label: "Email" },
    // Active is not mapped in Import 1.0 — new members default to active via
    // createMember; exposing a dead mapping target was misleading.
    { field: "skip", label: "Skip column" },
  ];
}

/** Mask OIB for table display — never show the full value. */
export function maskOib(raw: string | null | undefined): string {
  if (raw == null) return "—";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "—";
  const last2 = digits.slice(-2);
  return `** *** **${last2}`;
}

/** Mask email for normal UI. Keeps the first character and the public suffix only. */
export function maskEmail(raw: string | null | undefined): string {
  if (raw == null) return "—";
  const trimmed = String(raw).trim();
  if (!trimmed) return "—";
  const at = trimmed.indexOf("@");
  if (at <= 0) return "••••";
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const suffix = dot > 0 ? domain.slice(dot) : "";
  return `${local.slice(0, 1)}•••@•••${suffix}`;
}

/** Mask phone for normal UI. Shows only the last two digits. */
export function maskPhone(raw: string | null | undefined): string {
  if (raw == null) return "—";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "—";
  return `••• ••${digits.slice(-2)}`;
}

/**
 * Browser File → ParsedImportSheet via exceljs/CSV parsers.
 */
export async function parseImportFile(file: File): Promise<ParsedImportSheet> {
  if (!isAllowedImportMime(file.type)) {
    // Extension check inside parseImportBuffer remains authoritative.
  }
  const buffer = new Uint8Array(await file.arrayBuffer());
  return parseImportBuffer(buffer, file.name);
}

export { suggestColumnMapping, applyColumnMapping };

export function validateMappedRowIssues(
  mapped: MappedImportValues
): ValidationIssue[] {
  return validateMappedRow(mapped).issues;
}

/** Re-export for contract tests / UI helpers. */
export { validateMappedRow, planParentImport };

/**
 * Build ImportRow[] from a parsed sheet + mapping.
 * Pass club roster from loadImportExistingMembers so classifyImportRows can
 * apply OIB / external_code / name+DOB matching.
 */
export function buildImportRows(
  sheet: ParsedImportSheet,
  mapping: ColumnMapping,
  existingMembers: ExistingMemberCandidate[] = []
): ImportRow[] {
  const prepared = sheet.rows.map((source, index) => {
    const mapped = applyColumnMapping(source, mapping);
    const validation = validateMappedRow(mapped);
    const schemaUnsupported = SCHEMA_UNSUPPORTED_FIELDS.filter((field) =>
      Boolean(mapped[field])
    ) as ImportRow["schemaUnsupported"];

    // Prefer parser-tracked source row (survives skipped blanks); fall back
    // to dense index+2 only for synthetic sheets without sourceRowNumbers.
    const sourceRow = sheet.sourceRowNumbers[index] ?? index + 2;

    return {
      rowNumber: sourceRow,
      source,
      mapped,
      issues: validation.issues,
      schemaUnsupported,
    };
  });

  const emailDispositions = classifyEmailDispositions(
    prepared.map((entry) => ({
      rowNumber: entry.rowNumber,
      email: entry.mapped.email,
    }))
  );

  const withParents = prepared.map((entry, index) => {
    const assignment = emailDispositions[index]!;
    const familyContactHint =
      assignment.disposition === "family_contact"
        ? assignment.normalizedEmail
        : null;
    const parentPlan = planParentImport(
      entry.mapped.parent_names_raw,
      entry.mapped.email,
      entry.mapped.phone,
      { familyContactHint }
    );
    const issues = [
      ...entry.issues,
      ...emailDispositionIssues(assignment),
    ];

    return {
      ...entry,
      issues,
      parentPlan,
      emailDisposition: toRowEmailDisposition(assignment),
    };
  });

  const classifications = classifyDuplicateRows(
    withParents.map((entry) => ({
      ...entry.mapped,
      issues: entry.issues,
      rowNumber: entry.rowNumber,
    })),
    existingMembers
  );

  return withParents.map((entry, index) => {
    const classification = classifications[index]!;
    const plannedAction = classification.plannedAction;
    // Import 1.7: parent review does not deselect valid New candidates.
    // Member-only selection — parents remain deferred / review-only.
    const selected = defaultImportRowSelected({
      duplicateClass: classification.class,
      plannedAction,
      issues: entry.issues,
    });

    return {
      rowNumber: entry.rowNumber,
      source: entry.source,
      mapped: entry.mapped,
      issues: entry.issues,
      duplicateClass: classification.class,
      matches: classification.matches,
      plannedAction,
      parentPlan: entry.parentPlan,
      schemaUnsupported: entry.schemaUnsupported,
      selected,
      duplicateTransparency: classification.transparency,
      emailDisposition: entry.emailDisposition,
    };
  });
}

/** Thin alias used by contract tests. */
export function classifyImportRows(
  mappedRows: Array<{
    rowNumber: number;
    source: Record<string, string>;
    mapped: MappedImportValues;
    issues: ValidationIssue[];
    parentPlan: ImportRow["parentPlan"];
    schemaUnsupported: ImportRow["schemaUnsupported"];
  }>,
  existingMembers: ExistingMemberCandidate[] = []
): ImportRow[] {
  const sheetLike: ParsedImportSheet = {
    sheetName: "composed",
    headers: [],
    rows: mappedRows.map((r) => r.source),
    sourceRowNumbers: mappedRows.map((r) => r.rowNumber),
    rowCount: mappedRows.length,
    format: "csv",
    warnings: [],
  };
  // Prefer direct composition when rows are already mapped.
  void sheetLike;

  const emailDispositions = classifyEmailDispositions(
    mappedRows.map((entry) => ({
      rowNumber: entry.rowNumber,
      email: entry.mapped.email,
    }))
  );

  const classifications = classifyDuplicateRows(
    mappedRows.map((entry) => ({
      ...entry.mapped,
      issues: entry.issues,
      rowNumber: entry.rowNumber,
    })),
    existingMembers
  );

  return mappedRows.map((entry, index) => {
    const classification = classifications[index]!;
    const assignment = emailDispositions[index]!;
    const issues = [
      ...entry.issues,
      ...emailDispositionIssues(assignment),
    ];
    const plannedAction = classification.plannedAction;
    const selected = defaultImportRowSelected({
      duplicateClass: classification.class,
      plannedAction,
      issues,
    });

    return {
      rowNumber: entry.rowNumber,
      source: entry.source,
      mapped: entry.mapped,
      issues,
      duplicateClass: classification.class,
      matches: classification.matches,
      plannedAction,
      parentPlan: entry.parentPlan,
      schemaUnsupported: entry.schemaUnsupported,
      selected,
      duplicateTransparency: classification.transparency,
      emailDisposition: toRowEmailDisposition(assignment),
    };
  });
}

/** Re-export selection helpers for UI / contract tests. */
export { defaultImportRowSelected, isMemberImportRowEligible };

export function summarizePreview(rows: ImportRow[]): ImportPreviewSummary {
  let validRows = 0;
  let invalidRows = 0;
  let warningRows = 0;
  let possibleDuplicates = 0;
  let skippedRows = 0;
  let readyToImport = 0;
  let schemaUnsupportedFieldCount = 0;
  let newCandidates = 0;
  let exactMatches = 0;
  let needsReviewRows = 0;
  let parentReviewRows = 0;
  let wouldCreateMembers = 0;

  for (const row of rows) {
    const hasError = row.issues.some((i) => i.severity === "error");
    const parentNeedsReview = row.parentPlan.status === "review";
    const hasWarning =
      row.issues.some((i) => i.severity === "warning") || parentNeedsReview;
    if (hasError || row.duplicateClass === "INVALID") invalidRows += 1;
    else if (!parentNeedsReview) validRows += 1;
    if (hasWarning) warningRows += 1;
    if (
      row.duplicateClass === "POSSIBLE_DUPLICATE" ||
      row.duplicateClass === "EXACT_MATCH" ||
      row.duplicateClass === "NEEDS_REVIEW"
    ) {
      possibleDuplicates += 1;
    }
    if (row.plannedAction === "skip" || !row.selected) skippedRows += 1;
    if (row.selected && row.plannedAction === "import_as_new") {
      readyToImport += 1;
      wouldCreateMembers += 1;
    }
    schemaUnsupportedFieldCount += row.schemaUnsupported.length;
    if (row.duplicateClass === "NEW") newCandidates += 1;
    if (row.duplicateClass === "EXACT_MATCH") exactMatches += 1;
    if (row.duplicateClass === "NEEDS_REVIEW") needsReviewRows += 1;
    if (parentNeedsReview) parentReviewRows += 1;
  }

  return {
    totalRows: rows.length,
    validRows,
    invalidRows,
    warningRows,
    possibleDuplicates,
    skippedRows,
    readyToImport,
    schemaUnsupportedFieldCount,
    newCandidates,
    exactMatches,
    needsReviewRows,
    parentReviewRows,
    wouldCreateMembers,
  };
}

// Dry-run execution stays in execute.ts / import-actions (server) so this
// module does not pull node:crypto into the ImportWizard client bundle.

export { TARGET_FIELDS };
