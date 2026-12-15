/**
 * Members Import 1.3 — duplicate review XLSX report (Agent 3).
 *
 * Consumes ImportRow.duplicateTransparency when present; otherwise falls back
 * from duplicateClass + legacy matchReasons (IMPORT_1_3_INTERFACE legacy table).
 * Does not re-run classification or invent match evidence.
 *
 * Privacy: no full OIB, no email/phone columns, no credentials, no cross-club data.
 * Formula injection: sanitize leading =+-@|
 */

import ExcelJS from "exceljs";

import type {
  DuplicateReportCategory,
  ImportRow,
  MatchReasonCode,
  MatchSourceKind,
  SuggestedDuplicateAction,
} from "./types";

export type DuplicateReportSummary = {
  totalSourceRows: number;
  confirmedMatches: number;
  possibleMatches: number;
  conflictingIdentities: number;
  invalidRows: number;
  newCandidates: number;
};

const CATEGORY_DEFINITIONS: Record<DuplicateReportCategory, string> = {
  confirmed_match:
    "Strong identity match to an existing club member (exact OIB, external code, or single name+DOB).",
  possible_match:
    "Soft or within-file signal that needs human review — not a confirmed identity.",
  conflicting_identity:
    "Conflicting identity signals (e.g. OIB points to one member, name+DOB to another).",
  invalid: "Row failed validation and cannot be imported as-is.",
  new_candidate: "No duplicate evidence — candidate for import as new.",
};

const REASON_LABELS: Record<MatchReasonCode, string> = {
  SAME_OIB: "Same OIB",
  SAME_EXTERNAL_CODE: "Same external code",
  SAME_NAME_DOB: "Same name + date of birth",
  CONFLICTING_IDENTITY: "Conflicting identity",
  WITHIN_FILE_DUPLICATE: "Within-file duplicate",
  EXISTING_DATABASE_MATCH: "Existing club member match",
  SOFT_EMAIL: "Soft email match",
  SOFT_PHONE: "Soft phone match",
};

const ACTION_LABELS: Record<SuggestedDuplicateAction, string> = {
  review_existing: "Review existing",
  skip: "Skip",
  manual_verification_required: "Manual verification required",
  import_as_new: "Import as new",
};

const CATEGORY_LABELS: Record<DuplicateReportCategory, string> = {
  confirmed_match: "Confirmed match",
  possible_match: "Possible match",
  conflicting_identity: "Conflicting identity",
  invalid: "Invalid",
  new_candidate: "New candidate",
};

/** Characters that can trigger spreadsheet formula injection when leading. */
const FORMULA_INJECTION_PREFIX = /^[=+\-@|]/;

/**
 * Neutralize formula/injection-prone leading characters for spreadsheet cells.
 * Prefixes a single quote so Excel/Sheets treat the value as text.
 */
export function sanitizeReportCell(value: string): string {
  if (!value) return value;
  if (FORMULA_INJECTION_PREFIX.test(value)) {
    return `'${value}`;
  }
  return value;
}

/**
 * Mutually exclusive primary report category — exactly one per row.
 * Mapping locked in IMPORT_1_3_INTERFACE.md.
 */
export function duplicateReportCategory(row: ImportRow): DuplicateReportCategory {
  switch (row.duplicateClass) {
    case "EXACT_MATCH":
      return "confirmed_match";
    case "POSSIBLE_DUPLICATE":
      return "possible_match";
    case "NEEDS_REVIEW":
      return "conflicting_identity";
    case "INVALID":
      return "invalid";
    case "NEW":
      return "new_candidate";
    default: {
      const _exhaustive: never = row.duplicateClass;
      return _exhaustive;
    }
  }
}

/** Summary counts — one category per row, no double-counting. */
export function summarizeDuplicateReport(
  rows: ImportRow[]
): DuplicateReportSummary {
  const summary: DuplicateReportSummary = {
    totalSourceRows: rows.length,
    confirmedMatches: 0,
    possibleMatches: 0,
    conflictingIdentities: 0,
    invalidRows: 0,
    newCandidates: 0,
  };

  for (const row of rows) {
    switch (duplicateReportCategory(row)) {
      case "confirmed_match":
        summary.confirmedMatches += 1;
        break;
      case "possible_match":
        summary.possibleMatches += 1;
        break;
      case "conflicting_identity":
        summary.conflictingIdentities += 1;
        break;
      case "invalid":
        summary.invalidRows += 1;
        break;
      case "new_candidate":
        summary.newCandidates += 1;
        break;
    }
  }

  return summary;
}

type ResolvedReportEvidence = {
  reasonCodes: MatchReasonCode[];
  sourceKind: MatchSourceKind | null;
  matchingRowNumber: number | null;
  matchingMemberRef: string | null;
  suggestedAction: SuggestedDuplicateAction;
  /** True when primary is not within-file but within-file evidence also exists. */
  secondaryWithinFileOverlap: boolean;
};

/**
 * Map legacy matchReasons tokens → MatchReasonCode[] per interface table.
 * Ignores opaque tokens like import_row:N (those are refs, not reason codes).
 */
export function legacyMatchReasonsToCodes(
  matchReasons: string[]
): MatchReasonCode[] {
  const tokens = new Set(matchReasons);
  const codes: MatchReasonCode[] = [];
  const add = (code: MatchReasonCode) => {
    if (!codes.includes(code)) codes.push(code);
  };

  if (tokens.has("oib")) {
    add("SAME_OIB");
    add("EXISTING_DATABASE_MATCH");
  }
  if (tokens.has("external_code")) {
    add("SAME_EXTERNAL_CODE");
    add("EXISTING_DATABASE_MATCH");
  }
  if (tokens.has("name") && tokens.has("date_of_birth")) {
    add("SAME_NAME_DOB");
  }
  if (tokens.has("oib_conflict") || tokens.has("external_code_conflict")) {
    add("CONFLICTING_IDENTITY");
  }
  if (tokens.has("within_file_oib")) {
    add("WITHIN_FILE_DUPLICATE");
    add("SAME_OIB");
  }
  if (tokens.has("within_file_external_code")) {
    add("WITHIN_FILE_DUPLICATE");
    add("SAME_EXTERNAL_CODE");
  }
  if (tokens.has("within_file_name_dob")) {
    add("WITHIN_FILE_DUPLICATE");
    add("SAME_NAME_DOB");
  }
  if (tokens.has("email")) {
    add("SOFT_EMAIL");
  }
  if (tokens.has("phone")) {
    add("SOFT_PHONE");
  }

  return codes;
}

function parseImportRowRef(matchReasons: string[]): number | null {
  for (const token of matchReasons) {
    const m = /^import_row:(\d+)$/.exec(token);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

function isWithinFileMatch(match: ImportRow["matches"][number]): boolean {
  return (
    match.matchReasons.some(
      (r) =>
        r.startsWith("within_file_") ||
        r === "import_row" ||
        /^import_row:\d+$/.test(r)
    ) ||
    match.evidence?.sourceKind === "within_file" ||
    (typeof match.id === "number" && match.id <= -1_000_000)
  );
}

function displayNameForRow(row: ImportRow): string {
  const parts = [row.mapped.last_name, row.mapped.first_name]
    .map((p) => (p ?? "").trim())
    .filter((p) => p.length > 0);
  return parts.length > 0 ? parts.join(" ") : "(unnamed)";
}

function suggestedActionFromPlanned(
  row: ImportRow
): SuggestedDuplicateAction {
  switch (row.plannedAction) {
    case "import_as_new":
      return "import_as_new";
    case "skip":
      return "skip";
    case "review_existing":
      return "review_existing";
    case "update_existing_unavailable":
      return "review_existing";
    default: {
      const _exhaustive: never = row.plannedAction;
      return _exhaustive;
    }
  }
}

function safeMemberRef(memberId: number): string {
  return `club member #${memberId}`;
}

function evidenceFromTransparency(row: ImportRow): ResolvedReportEvidence | null {
  const transparency = row.duplicateTransparency;
  if (!transparency) return null;

  const primary = transparency.primary;
  const evidences = transparency.evidences ?? [];
  const hasWithinFile = evidences.some((e) => e.sourceKind === "within_file");

  if (!primary) {
    return {
      reasonCodes: [],
      sourceKind: null,
      matchingRowNumber: null,
      matchingMemberRef: null,
      suggestedAction: suggestedActionFromPlanned(row),
      secondaryWithinFileOverlap: hasWithinFile,
    };
  }

  return {
    reasonCodes: [...primary.reasonCodes],
    sourceKind: primary.sourceKind,
    matchingRowNumber: primary.matchingRowNumber,
    matchingMemberRef:
      primary.sourceKind === "existing_member"
        ? primary.matchingMemberRef
        : null,
    suggestedAction: primary.suggestedAction,
    secondaryWithinFileOverlap:
      primary.sourceKind !== "within_file" && hasWithinFile,
  };
}

/**
 * Fallback when duplicateTransparency is absent: use duplicateClass + matches
 * / matchReasons only. Does not invent strength summaries or extra codes.
 */
function evidenceFromLegacy(row: ImportRow): ResolvedReportEvidence {
  const reasonCodes: MatchReasonCode[] = [];
  let withinFileRow: number | null = null;
  let existingRef: string | null = null;
  let hasWithinFile = false;
  let hasExisting = false;

  for (const match of row.matches) {
    const fromEvidence = match.evidence;
    const codes = fromEvidence
      ? [...fromEvidence.reasonCodes]
      : legacyMatchReasonsToCodes(match.matchReasons);

    for (const code of codes) {
      if (!reasonCodes.includes(code)) reasonCodes.push(code);
    }

    const within = fromEvidence
      ? fromEvidence.sourceKind === "within_file"
      : isWithinFileMatch(match);

    if (within) {
      hasWithinFile = true;
      if (withinFileRow == null) {
        withinFileRow =
          fromEvidence?.matchingRowNumber ??
          parseImportRowRef(match.matchReasons);
      }
    } else {
      hasExisting = true;
      if (existingRef == null) {
        existingRef =
          fromEvidence?.matchingMemberRef ?? safeMemberRef(match.id);
      }
    }
  }

  // Prefer existing_member as the primary display source when both exist;
  // within-file is surfaced only via the secondary flag column.
  let sourceKind: MatchSourceKind | null = null;
  let matchingRowNumber: number | null = null;
  let matchingMemberRef: string | null = null;

  if (hasExisting) {
    sourceKind = "existing_member";
    matchingMemberRef = existingRef;
  } else if (hasWithinFile) {
    sourceKind = "within_file";
    matchingRowNumber = withinFileRow;
  }

  return {
    reasonCodes,
    sourceKind,
    matchingRowNumber,
    matchingMemberRef,
    suggestedAction: suggestedActionFromPlanned(row),
    secondaryWithinFileOverlap: hasWithinFile && hasExisting,
  };
}

export function resolveReportEvidence(row: ImportRow): ResolvedReportEvidence {
  return evidenceFromTransparency(row) ?? evidenceFromLegacy(row);
}

function formatReasonCodes(codes: MatchReasonCode[]): string {
  if (codes.length === 0) return "";
  return codes.map((c) => REASON_LABELS[c] ?? c).join("; ");
}

function formatMatchSource(kind: MatchSourceKind | null): string {
  if (kind === "within_file") return "Within file";
  if (kind === "existing_member") return "Existing club member";
  return "";
}

function formatMatchingRef(evidence: ResolvedReportEvidence): string {
  if (evidence.sourceKind === "within_file") {
    return evidence.matchingRowNumber != null
      ? `Row ${evidence.matchingRowNumber}`
      : "";
  }
  if (evidence.sourceKind === "existing_member") {
    return evidence.matchingMemberRef ?? "";
  }
  return "";
}

function reviewStatus(row: ImportRow): "selected" | "skipped" {
  return row.selected ? "selected" : "skipped";
}

function setTextCell(
  cell: ExcelJS.Cell,
  value: string | number | null | undefined
): void {
  if (value == null) {
    cell.value = "";
    return;
  }
  if (typeof value === "number") {
    cell.value = value;
    return;
  }
  cell.value = sanitizeReportCell(value);
}

/**
 * Build a privacy-safe duplicate review workbook.
 * Sheets: Summary (category counts + definitions), All rows (detail).
 */
export function buildDuplicateReviewReport(
  rows: ImportRow[]
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ABASA Members Import";
  workbook.created = new Date();

  const summary = summarizeDuplicateReport(rows);
  const summarySheet = workbook.addWorksheet("Summary");
  summarySheet.columns = [{ width: 24 }, { width: 10 }, { width: 72 }];
  const summaryHeader = summarySheet.addRow([
    "Category",
    "Count",
    "Definition",
  ]);
  summaryHeader.font = { bold: true };

  const summaryRows: Array<{
    category: string;
    count: number;
    definition: string;
  }> = [
    {
      category: "Total source rows",
      count: summary.totalSourceRows,
      definition: "All rows included in this report (one primary category each).",
    },
    {
      category: CATEGORY_LABELS.confirmed_match,
      count: summary.confirmedMatches,
      definition: CATEGORY_DEFINITIONS.confirmed_match,
    },
    {
      category: CATEGORY_LABELS.possible_match,
      count: summary.possibleMatches,
      definition: CATEGORY_DEFINITIONS.possible_match,
    },
    {
      category: CATEGORY_LABELS.conflicting_identity,
      count: summary.conflictingIdentities,
      definition: CATEGORY_DEFINITIONS.conflicting_identity,
    },
    {
      category: CATEGORY_LABELS.invalid,
      count: summary.invalidRows,
      definition: CATEGORY_DEFINITIONS.invalid,
    },
    {
      category: CATEGORY_LABELS.new_candidate,
      count: summary.newCandidates,
      definition: CATEGORY_DEFINITIONS.new_candidate,
    },
  ];

  for (const row of summaryRows) {
    const excelRow = summarySheet.addRow([
      row.category,
      row.count,
      row.definition,
    ]);
    setTextCell(excelRow.getCell(1), row.category);
    excelRow.getCell(2).value = row.count;
    setTextCell(excelRow.getCell(3), row.definition);
  }

  const detailSheet = workbook.addWorksheet("All rows");
  const headers = [
    "Source row number",
    "Member display name",
    "Duplicate classification",
    "Match reason",
    "Match source",
    "Matching row number or safe ref",
    "Suggested action",
    "Review status",
    "Secondary within-file overlap",
  ];
  detailSheet.addRow(headers);
  detailSheet.getRow(1).font = { bold: true };
  detailSheet.columns = [
    { width: 16 },
    { width: 28 },
    { width: 22 },
    { width: 48 },
    { width: 22 },
    { width: 28 },
    { width: 28 },
    { width: 14 },
    { width: 28 },
  ];

  for (const row of rows) {
    const category = duplicateReportCategory(row);
    const evidence = resolveReportEvidence(row);
    const values: Array<string | number> = [
      row.rowNumber,
      displayNameForRow(row),
      CATEGORY_LABELS[category],
      formatReasonCodes(evidence.reasonCodes),
      formatMatchSource(evidence.sourceKind),
      formatMatchingRef(evidence),
      ACTION_LABELS[evidence.suggestedAction],
      reviewStatus(row),
      evidence.secondaryWithinFileOverlap ? "yes" : "",
    ];

    const excelRow = detailSheet.addRow(values);
    excelRow.getCell(1).value = row.rowNumber;
    for (let i = 2; i <= values.length; i += 1) {
      const v = values[i - 1];
      setTextCell(excelRow.getCell(i), typeof v === "number" ? String(v) : v);
    }
  }

  return workbook.xlsx.writeBuffer().then((buffer) => {
    if (buffer instanceof Uint8Array) {
      return new Uint8Array(buffer);
    }
    return new Uint8Array(buffer as ArrayBuffer);
  });
}

/** Re-export labels for UI / Agent 2 wiring without inventing copy. */
export const DUPLICATE_REPORT_CATEGORY_LABELS = CATEGORY_LABELS;
export const DUPLICATE_REPORT_REASON_LABELS = REASON_LABELS;
export const DUPLICATE_REPORT_ACTION_LABELS = ACTION_LABELS;
