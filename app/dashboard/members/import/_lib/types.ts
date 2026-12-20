/**
 * Members Import 1.4 — shared contracts (extends 1.3 transparency).
 *
 * IDENTITY COLUMNS: public.members includes oib and external_code (plus
 * gender/address behind MEMBERS_IDENTITY_COLUMNS_ENABLED). Duplicate matching
 * uses oib / external_code when present; see duplicates.ts + match-evidence.
 *
 * SAFE PERSISTENCE: dedicated bulk persist path (not createMember). Live writes
 * remain blocked by IMPORT_PRODUCTION_WRITES_ENABLED === false.
 *
 * DUPLICATE TRANSPARENCY: MatchReasonCode / MatchEvidence explain WHY a row
 * was flagged. UI and XLSX report consume these codes — do not invent new ones
 * outside Import 1.3/1.4 interface docs.
 *
 * EMAIL (Import 1.6): production has members_email_key (global unique on
 * members.email). Within-batch shared emails use family_contact disposition →
 * members.family_contact_email (non-unique); never silently NULL email to
 * bypass uniqueness. See IMPORT_1_6_INTERFACE.md + email-disposition.ts.
 *
 * Source fields that remain unsupported for persistence (while the flag is
 * false) are retained on ImportRow as schemaUnsupported — never silently
 * discarded. public.parents has name/email/phone only (no club_id).
 *
 * PRODUCTION WRITES: gated off. See execute.ts / IMPORT_PRODUCTION_WRITES.
 * See: IMPORT_1_4_INTERFACE.md, IMPORT_1_6_INTERFACE.md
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

/**
 * Stable match reason codes for Import 1.3 transparency.
 * UI and report map these to copy — do not invent codes in presentation layers.
 */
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

/** Structured evidence for one match target (file row or club member). */
export type MatchEvidence = {
  reasonCodes: MatchReasonCode[];
  /** Primary reason for display (first strong, else first). */
  primaryReason: MatchReasonCode;
  sourceKind: MatchSourceKind;
  /** 1-based Excel/CSV source row when within_file; null for DB. */
  matchingRowNumber: number | null;
  /** Safe opaque ref for DB matches — e.g. "club member #42". */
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

/** Mutually exclusive report summary category (exactly one per row). */
export type DuplicateReportCategory =
  | "confirmed_match"
  | "possible_match"
  | "conflicting_identity"
  | "invalid"
  | "new_candidate";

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
  /**
   * 1-based source row numbers parallel to `rows` (Excel row / CSV record
   * index in the original file). Blank/skipped rows are omitted from both
   * arrays but numbers still point at the real workbook/file position.
   */
  sourceRowNumbers: number[];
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
  /** Legacy string tokens (kept for regression); prefer evidence.reasonCodes. */
  matchReasons: string[];
  /** Import 1.3 structured evidence for this match target. */
  evidence?: MatchEvidence;
};

/**
 * Parent planning statuses. `link_existing` / `create_candidate` are reserved
 * for a future tenancy-safe parent write path — Import 1.4 keeps writes off.
 */
export type ParentLinkPlanStatus =
  | "none"
  | "review"
  | "deferred"
  | "link_existing"
  | "create_candidate";

export type ParentImportPlan = {
  raw: string | null;
  status: ParentLinkPlanStatus;
  note: string;
  /** Never creates Auth users or sends invites. */
  willCreateAuthUser: false;
};

/**
 * Import 1.6 — how a source email maps onto members columns.
 * Preserve source email in reporting for every disposition (never silent discard).
 */
export type ImportEmailDisposition =
  | "member_email" // unique in batch → members.email
  | "family_contact" // shared in batch → members.family_contact_email; email null (explicit)
  | "review" // ambiguous → do not auto-assign either column
  | "none"; // no source email

/** Per-row disposition report attached by the pipeline / persist planner. */
export type ImportRowEmailDisposition = {
  disposition: ImportEmailDisposition;
  /** Trimmed source email string; null only when disposition is none. */
  sourceEmail: string | null;
  /** Normalized key used for within-batch sharing (lowercased). */
  normalizedEmail: string | null;
  /** How many batch rows share normalizedEmail (0 when none / empty). */
  sharedBatchCount: number;
  /** Explicit human-readable disposition note (no silent discard). */
  reportNote: string;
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
  /** Import 1.3 explainable duplicate evidence (always set by pipeline). */
  duplicateTransparency?: DuplicateTransparency;
  /** Import 1.6 email column disposition (set by pipeline / persist planner). */
  emailDisposition?: ImportRowEmailDisposition;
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
  /** Import 1.4 — additive transparency counts. */
  newCandidates: number;
  exactMatches: number;
  needsReviewRows: number;
  parentReviewRows: number;
  /** Selected rows that would insert as new members (dry-run count). */
  wouldCreateMembers: number;
};

/**
 * `live` is reserved for a future owner-approved enablement.
 * resolveSafeMode must coerce away from live while the write gate is false.
 */
export type ImportExecutionMode = "dry_run" | "disabled_production" | "live";

/** Server-built insert payload for bulk import (never via createMember). */
export type ImportMemberPersistPayload = {
  club_id: string;
  first_name: string;
  last_name: string;
  /** Member own email only when email_disposition=member_email. */
  email: string | null;
  /** Non-unique family/shared contact; requires draft column migration. */
  family_contact_email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  external_code: string | null;
  oib: string | null;
  gender: string | null;
  address: string | null;
  active: true;
  email_disposition: ImportEmailDisposition;
};

/** Opaque import-run id for future idempotency (writes still disabled). */
export type ImportRunId = string;

export type PreflightRecheckResult = {
  ok: boolean;
  rosterComplete: boolean;
  blockedRows: Array<{ rowNumber: number; reason: string }>;
  eligibleRowNumbers: number[];
};

/**
 * Production member inserts are NOT authorised for this development milestone.
 * Execution always returns dry-run results unless explicitly overridden in
 * isolated synthetic tests (never against production).
 *
 * EMAIL: production HAS members_email_key (global unique on members.email;
 * owner-confirmed). Import uses email disposition so shared family contacts
 * go to family_contact_email (non-unique) rather than silently NULLing
 * members.email. Never drop members_email_key in this milestone.
 * See email-disposition.ts + docs/migrations/members-import-1-6-family-contact-email-draft.sql.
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
  /** Server fingerprint of the canonical plan. Null for legacy envelopes. */
  canonicalFingerprint?: string | null;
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
