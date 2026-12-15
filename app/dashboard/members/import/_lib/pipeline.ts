/**
 * Members Import 1.0 — UI-facing pipeline composition.
 *
 * This worktree ships placeholder helpers that match the shared type contracts
 * so the Import wizard can run end-to-end (CSV dry-run) without sibling modules.
 *
 * TODO(agent-7): replace local helpers with real imports from:
 *   ./parse (parseImportFile)
 *   ./column-mapping (suggestColumnMapping, applyColumnMapping)
 *   ./validate (validateMappedRow)
 *   ./duplicates (classifyImportRows)
 *   ./parents (planParentImport)
 *   ./execute (executeMemberImport → dry-run)
 */

import {
  DEFAULT_COLUMN_MAPPING,
  IMPORT_PRODUCTION_WRITES_ENABLED,
  SCHEMA_UNSUPPORTED_FIELDS,
  type ColumnMapping,
  type DuplicateClass,
  type ImportExecutionResult,
  type ImportPreviewSummary,
  type ImportRow,
  type ImportTargetField,
  type MappedImportValues,
  type NameParseResult,
  type ParentImportPlan,
  type ParsedImportSheet,
  type PlannedAction,
  type ValidationIssue,
} from "./types";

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
    { field: "active", label: "Active" },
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

function splitCroatianFullName(raw: string): NameParseResult {
  const trimmed = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!trimmed) {
    return {
      firstName: null,
      lastName: null,
      ambiguous: true,
      reason: "empty_name",
      raw: raw ?? "",
    };
  }
  const tokens = trimmed.split(" ");
  if (tokens.length === 1) {
    return {
      firstName: null,
      lastName: tokens[0] ?? null,
      ambiguous: true,
      reason: "single_token",
      raw: trimmed,
    };
  }
  if (tokens.length === 2) {
    return {
      firstName: tokens[1]!,
      lastName: tokens[0]!,
      ambiguous: false,
      raw: trimmed,
    };
  }
  return {
    firstName: tokens[tokens.length - 1]!,
    lastName: tokens.slice(0, -1).join(" "),
    ambiguous: true,
    reason: "multi_token",
    raw: trimmed,
  };
}

function parseCsvText(text: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const parseLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        cells.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current);
    return cells.map((c) => c.trim());
  };

  const headers = parseLine(lines[0]!);
  const rows = lines.slice(1).map((line) => {
    const cells = parseLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? "";
    });
    return row;
  });

  return { headers, rows };
}

/**
 * Parse an uploaded import file.
 * TODO(agent-7): delegate to ./parse parseImportFile (xlsx + csv).
 */
export async function parseImportFile(file: File): Promise<ParsedImportSheet> {
  const name = file.name.toLowerCase();
  const warnings: string[] = [];

  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    // Placeholder: real xlsx parsing lands with Agent 1 / Agent 7 wiring.
    warnings.push(
      "XLSX parsing is pending Agent 1 wiring — upload CSV for local UI dry-run."
    );
    return {
      sheetName: file.name,
      headers: [],
      rows: [],
      rowCount: 0,
      format: "xlsx",
      warnings,
    };
  }

  const text = await file.text();
  const { headers, rows } = parseCsvText(text);
  if (headers.length === 0) {
    warnings.push("No header row detected.");
  }

  return {
    sheetName: file.name,
    headers,
    rows,
    rowCount: rows.length,
    format: "csv",
    warnings,
  };
}

/**
 * Suggest column mapping from headers.
 * TODO(agent-7): replace with ./column-mapping suggestColumnMapping.
 */
export function suggestColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalized = new Map(
    headers.map((h) => [h.trim().toLowerCase(), h] as const)
  );

  for (const [field, defaultHeader] of Object.entries(DEFAULT_COLUMN_MAPPING) as Array<
    [ImportTargetField, string | null | undefined]
  >) {
    if (!defaultHeader) continue;
    const exact = headers.find((h) => h.trim() === defaultHeader);
    if (exact) {
      mapping[field] = exact;
      continue;
    }
    const fuzzy = normalized.get(defaultHeader.toLowerCase());
    if (fuzzy) mapping[field] = fuzzy;
  }

  if (mapping.last_name && !mapping.first_name) {
    mapping.first_name = mapping.last_name;
  }

  return mapping;
}

function cellOf(
  row: Record<string, string>,
  header: string | null | undefined
): string | null {
  if (!header) return null;
  const raw = row[header];
  if (raw == null) return null;
  const t = String(raw).trim();
  return t === "" ? null : t;
}

export function applyColumnMapping(
  row: Record<string, string>,
  mapping: ColumnMapping
): MappedImportValues {
  const sharedName =
    mapping.last_name &&
    mapping.first_name &&
    mapping.last_name === mapping.first_name
      ? mapping.last_name
      : mapping.last_name && !mapping.first_name
        ? mapping.last_name
        : null;

  let first_name: string | null = null;
  let last_name: string | null = null;
  let nameParse: NameParseResult | null = null;

  if (sharedName) {
    const rawName = cellOf(row, sharedName) ?? "";
    nameParse = splitCroatianFullName(rawName);
    first_name = nameParse.firstName;
    last_name = nameParse.lastName;
  } else {
    first_name = cellOf(row, mapping.first_name);
    last_name = cellOf(row, mapping.last_name);
  }

  return {
    external_code: cellOf(row, mapping.external_code),
    first_name,
    last_name,
    parent_names_raw: cellOf(row, mapping.parent_names_raw),
    date_of_birth: cellOf(row, mapping.date_of_birth),
    gender: cellOf(row, mapping.gender),
    oib: cellOf(row, mapping.oib),
    phone: cellOf(row, mapping.phone),
    address: cellOf(row, mapping.address),
    email: cellOf(row, mapping.email),
    nameParse,
  };
}

/**
 * Validate one mapped row.
 * TODO(agent-7): replace with ./validate validateMappedRow.
 */
export function validateMappedRow(mapped: MappedImportValues): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!mapped.first_name && !mapped.last_name) {
    issues.push({
      field: "row",
      severity: "error",
      code: "name_required",
      message: "First or last name is required.",
    });
  } else if (mapped.nameParse?.ambiguous) {
    issues.push({
      field: "first_name",
      severity: "warning",
      code: "name_ambiguous",
      message: "Name split is ambiguous — review before import.",
    });
  }

  if (mapped.email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mapped.email)) {
      issues.push({
        field: "email",
        severity: "error",
        code: "email_invalid",
        message: "Email format looks invalid.",
      });
    }
  }

  if (mapped.oib) {
    const digits = mapped.oib.replace(/\D/g, "");
    if (digits.length > 0 && digits.length !== 11) {
      issues.push({
        field: "oib",
        severity: "warning",
        code: "oib_format",
        message: "OIB should be 11 digits (preview only; not persisted).",
      });
    }
  }

  if (mapped.date_of_birth) {
    const normalized = mapped.date_of_birth.includes(".")
      ? mapped.date_of_birth.split(".").reverse().join("-")
      : mapped.date_of_birth;
    if (Number.isNaN(Date.parse(normalized))) {
      issues.push({
        field: "date_of_birth",
        severity: "warning",
        code: "dob_unparsed",
        message: "Date of birth could not be parsed.",
      });
    }
  }

  for (const field of SCHEMA_UNSUPPORTED_FIELDS) {
    if (mapped[field]) {
      issues.push({
        field,
        severity: "info",
        code: "schema_unsupported",
        message: `${field} cannot be persisted without a schema migration.`,
      });
    }
  }

  return issues;
}

/**
 * Plan parent handling for one row.
 * TODO(agent-7): replace with ./parents planParentImport.
 */
export function planParentImport(
  rawParentNames: string | null | undefined
): ParentImportPlan {
  const raw =
    rawParentNames == null || !String(rawParentNames).trim()
      ? null
      : String(rawParentNames).trim().replace(/\s+/g, " ");

  if (!raw) {
    return {
      raw: null,
      status: "none",
      note: "No parent names provided. Import 1.0 never creates Auth users.",
      willCreateAuthUser: false,
    };
  }

  if (/\s+i\s+|[,;/&]/i.test(raw) || raw.split(" ").length !== 2) {
    return {
      raw,
      status: "review",
      note: "Parent names need manual review; no Auth user will be created.",
      willCreateAuthUser: false,
    };
  }

  return {
    raw,
    status: "deferred",
    note: "Parent linking deferred; no Auth user or invite in Import 1.0.",
    willCreateAuthUser: false,
  };
}

/**
 * Classify rows for duplicates / planned actions.
 * TODO(agent-7): replace with ./duplicates classifyImportRows (club-scoped matches).
 */
export function classifyImportRows(
  mappedRows: Array<{
    rowNumber: number;
    source: Record<string, string>;
    mapped: MappedImportValues;
    issues: ValidationIssue[];
    parentPlan: ParentImportPlan;
    schemaUnsupported: ImportRow["schemaUnsupported"];
  }>
): ImportRow[] {
  const seenKeys = new Map<string, number>();

  return mappedRows.map((entry) => {
    const hasError = entry.issues.some((i) => i.severity === "error");
    const key = [
      (entry.mapped.last_name ?? "").toLowerCase(),
      (entry.mapped.first_name ?? "").toLowerCase(),
      entry.mapped.date_of_birth ?? "",
      entry.mapped.oib ?? "",
    ].join("|");

    let duplicateClass: DuplicateClass;
    let plannedAction: PlannedAction;
    const matches: ImportRow["matches"] = [];

    if (hasError) {
      duplicateClass = "INVALID";
      plannedAction = "skip";
    } else if (seenKeys.has(key) && key.replace(/\|/g, "").length > 0) {
      duplicateClass = "POSSIBLE_DUPLICATE";
      plannedAction = "review_existing";
      const prior = seenKeys.get(key)!;
      matches.push({
        id: prior,
        first_name: entry.mapped.first_name ?? "",
        last_name: entry.mapped.last_name ?? "",
        email: entry.mapped.email,
        phone: entry.mapped.phone,
        date_of_birth: entry.mapped.date_of_birth,
        matchReasons: ["same_name_dob_or_oib_in_file"],
      });
    } else {
      duplicateClass = "NEW";
      plannedAction = "import_as_new";
      if (key.replace(/\|/g, "").length > 0) {
        seenKeys.set(key, entry.rowNumber);
      }
    }

    const selected =
      plannedAction === "import_as_new" &&
      !hasError &&
      entry.parentPlan.status !== "review";

    return {
      rowNumber: entry.rowNumber,
      source: entry.source,
      mapped: entry.mapped,
      issues: entry.issues,
      duplicateClass,
      matches,
      plannedAction,
      parentPlan: entry.parentPlan,
      schemaUnsupported: entry.schemaUnsupported,
      selected,
    };
  });
}

/** Build ImportRow[] from a parsed sheet + mapping. */
export function buildImportRows(
  sheet: ParsedImportSheet,
  mapping: ColumnMapping
): ImportRow[] {
  const prepared = sheet.rows.map((source, index) => {
    const mapped = applyColumnMapping(source, mapping);
    const issues = validateMappedRow(mapped);
    const parentPlan = planParentImport(mapped.parent_names_raw);
    const schemaUnsupported = SCHEMA_UNSUPPORTED_FIELDS.filter(
      (field) => Boolean(mapped[field])
    ) as ImportRow["schemaUnsupported"];

    return {
      rowNumber: index + 2, // 1-based data rows after header
      source,
      mapped,
      issues,
      parentPlan,
      schemaUnsupported,
    };
  });

  return classifyImportRows(prepared);
}

export function summarizePreview(rows: ImportRow[]): ImportPreviewSummary {
  let validRows = 0;
  let invalidRows = 0;
  let warningRows = 0;
  let possibleDuplicates = 0;
  let skippedRows = 0;
  let readyToImport = 0;
  let schemaUnsupportedFieldCount = 0;

  for (const row of rows) {
    const hasError = row.issues.some((i) => i.severity === "error");
    const hasWarning = row.issues.some((i) => i.severity === "warning");
    if (hasError || row.duplicateClass === "INVALID") invalidRows += 1;
    else validRows += 1;
    if (hasWarning) warningRows += 1;
    if (
      row.duplicateClass === "POSSIBLE_DUPLICATE" ||
      row.duplicateClass === "EXACT_MATCH"
    ) {
      possibleDuplicates += 1;
    }
    if (row.plannedAction === "skip" || !row.selected) skippedRows += 1;
    if (row.selected && row.plannedAction === "import_as_new") {
      readyToImport += 1;
    }
    schemaUnsupportedFieldCount += row.schemaUnsupported.length;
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
  };
}

/**
 * Dry-run execution only — never persists.
 * TODO(agent-7): replace with ./execute executeMemberImport.
 */
export function executeMemberImportDryRun(
  rows: ImportRow[],
  clubId = "ui-dry-run"
): ImportExecutionResult {
  void IMPORT_PRODUCTION_WRITES_ENABLED;

  let imported = 0;
  let skipped = 0;
  let failed = 0;
  let needsReview = 0;

  const rowResults = rows.map((row) => {
    if (!row.selected) {
      skipped += 1;
      return {
        rowNumber: row.rowNumber,
        status: "skipped" as const,
        detail: "Row not selected for import.",
      };
    }
    if (row.duplicateClass === "INVALID" || row.plannedAction === "skip") {
      failed += 1;
      return {
        rowNumber: row.rowNumber,
        status: "failed" as const,
        detail: "Row failed validation.",
      };
    }
    if (
      row.plannedAction === "review_existing" ||
      row.duplicateClass === "POSSIBLE_DUPLICATE" ||
      row.duplicateClass === "NEEDS_REVIEW"
    ) {
      needsReview += 1;
      return {
        rowNumber: row.rowNumber,
        status: "needs_review" as const,
        detail: "Needs review before import.",
      };
    }
    imported += 1;
    return {
      rowNumber: row.rowNumber,
      status: "dry_run" as const,
      detail: "Would import as new member (dry run; not persisted).",
    };
  });

  return {
    mode: "dry_run",
    imported,
    skipped,
    failed,
    needsReview,
    persisted: false,
    message: `Production writes disabled. Dry-run for club ${clubId}: ${imported} would-import, ${skipped} skipped, ${failed} failed, ${needsReview} needs review.`,
    rowResults,
  };
}

export { TARGET_FIELDS };
