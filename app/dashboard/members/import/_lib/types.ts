/**
 * Members Import 1.2 — shared contracts for Agents 1–6.
 *
 * IDENTITY COLUMNS: public.members now includes oib and external_code (plus
 * gender/address behind MEMBERS_IDENTITY_COLUMNS_ENABLED). Duplicate matching
 * uses oib / external_code when present; see duplicates.ts.
 *
 * Source fields that remain unsupported for persistence (while the flag is
 * false) are retained on ImportRow as schemaUnsupported — never silently
 * discarded. public.parents has name/email/phone only (no club_id).
 *
 * PRODUCTION WRITES: gated off. See execute.ts / IMPORT_PRODUCTION_WRITES.
 * Staged rollout: docs/migrations/members-schema-extension-1-1-app-compat.md
 */

import {
  MEMBERS_IDENTITY_COLUMNS_ENABLED,
  membersIdentityUnsupportedFields,
} from "../../_lib/schema-extension";

export { MEMBERS_IDENTITY_COLUMNS_ENABLED };

export const IMPORT_SOURCE_COLUMNS = [
  "Šifra",
  "Prezime i ime",
  "Ime i prezime roditelja",
  "Datum Rođenja",
  "Spol",
  "OIB",
  "Telefon",
  "Adresa",
  "E-mail",
] as const;

export type ImportSourceColumn = (typeof IMPORT_SOURCE_COLUMNS)[number];

/** Destinations that exist on public.members today. */
export type PersistableMemberField =
  | "first_name"
  | "last_name"
  | "email"
  | "phone"
  | "date_of_birth"
  | "active";

/** Logical targets including preview-only / unsupported fields. */
export type ImportTargetField =
  | PersistableMemberField
  | "external_code"
  | "parent_names_raw"
  | "gender"
  | "oib"
  | "address"
  | "skip";

export type SchemaUnsupportedField =
  | "external_code"
  | "oib"
  | "gender"
  | "address";

export type ColumnMapping = Partial<
  Record<ImportTargetField, string | null>
>;

export type ValidationSeverity = "error" | "warning" | "info";

export type ValidationIssue = {
  field?: ImportTargetField | "row";
  severity: ValidationSeverity;
  code: string;
  message: string;
};

export type DuplicateClass =
  | "NEW"
  | "POSSIBLE_DUPLICATE"
  | "EXACT_MATCH"
  | "INVALID"
  | "NEEDS_REVIEW";

export type PlannedAction =
  | "import_as_new"
  | "skip"
  | "review_existing"
  | "update_existing_unavailable";

export type NameParseResult = {
  firstName: string | null;
  lastName: string | null;
  ambiguous: boolean;
  reason?: string;
  raw: string;
};

export type ParsedImportCell = string;

export type ParsedImportSheet = {
  sheetName: string;
  headers: string[];
  /** Each row is header → cell string (OIB/code kept as text). */
  rows: Record<string, ParsedImportCell>[];
  rowCount: number;
  format: "xlsx" | "csv";
  warnings: string[];
};

export type MappedImportValues = {
  external_code: string | null;
  first_name: string | null;
  last_name: string | null;
  parent_names_raw: string | null;
  date_of_birth: string | null;
  gender: string | null;
  oib: string | null;
  phone: string | null;
  address: string | null;
  email: string | null;
  nameParse: NameParseResult | null;
};

export type ExistingMemberMatch = {
  id: number;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  /** Optional when roster load / within-file peers include identity columns. */
  oib?: string | null;
  external_code?: string | null;
  matchReasons: string[];
};

export type ParentImportPlan = {
  raw: string | null;
  status: "none" | "review" | "deferred";
  note: string;
  /** Never creates Auth users or sends invites in Import 1.0. */
  willCreateAuthUser: false;
};

export type ImportRow = {
  rowNumber: number;
  source: Record<string, ParsedImportCell>;
  mapped: MappedImportValues;
  issues: ValidationIssue[];
  duplicateClass: DuplicateClass;
  matches: ExistingMemberMatch[];
  plannedAction: PlannedAction;
  parentPlan: ParentImportPlan;
  /** Fields present in the file that cannot be persisted without a migration. */
  schemaUnsupported: SchemaUnsupportedField[];
  selected: boolean;
};

export type ImportPreviewSummary = {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  warningRows: number;
  possibleDuplicates: number;
  skippedRows: number;
  readyToImport: number;
  schemaUnsupportedFieldCount: number;
};

export type ImportExecutionMode = "dry_run" | "disabled_production";

/**
 * Production member inserts are NOT authorised for this development milestone.
 * Execution always returns dry-run results unless explicitly overridden in
 * isolated synthetic tests (never against production).
 */
export const IMPORT_PRODUCTION_WRITES_ENABLED = false;

export type ImportExecutionRequest = {
  clubId: string;
  rows: ImportRow[];
  mode: ImportExecutionMode;
};

export type ImportExecutionResult = {
  mode: ImportExecutionMode;
  imported: number;
  skipped: number;
  failed: number;
  needsReview: number;
  /** Always false while IMPORT_PRODUCTION_WRITES_ENABLED is false. */
  persisted: boolean;
  message: string;
  rowResults: Array<{
    rowNumber: number;
    status: "imported" | "skipped" | "failed" | "needs_review" | "dry_run";
    detail?: string;
  }>;
};

export const DEFAULT_COLUMN_MAPPING: ColumnMapping = {
  external_code: "Šifra",
  // Source is "Prezime i ime" — name splitter produces last/first.
  last_name: "Prezime i ime",
  first_name: "Prezime i ime",
  parent_names_raw: "Ime i prezime roditelja",
  date_of_birth: "Datum Rođenja",
  gender: "Spol",
  oib: "OIB",
  phone: "Telefon",
  address: "Adresa",
  email: "E-mail",
};

export const PERSISTABLE_MEMBER_FIELDS: PersistableMemberField[] = [
  "first_name",
  "last_name",
  "email",
  "phone",
  "date_of_birth",
  "active",
];

/**
 * Identity fields remain unsupported until MEMBERS_IDENTITY_COLUMNS_ENABLED
 * is flipped after the owner-applied production migration.
 */
export const SCHEMA_UNSUPPORTED_FIELDS: readonly SchemaUnsupportedField[] =
  membersIdentityUnsupportedFields();
