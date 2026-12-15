/**
 * Members Import 1.6 — import-run identity + payload fingerprint helpers.
 *
 * Pure / side-effect free — no DB writes. Live inserts remain behind
 * IMPORT_PRODUCTION_WRITES_ENABLED (false). Draft RPC:
 * docs/migrations/members-import-1-6-bulk-rpc-draft.sql
 *
 * Canonical fingerprint rules (must match SQL server recompute)
 * -------------------------------------------------------------
 * Document shape (Postgres jsonb::text key order = length, then bytes):
 *
 *   { "v": 1, "rows": [ ... ], "clubId": "<uuid>" }
 *
 * Each row object (sorted by row_number ascending) includes:
 *   address, date_of_birth, email (lowercased), external_code,
 *   family_contact_email (lowercased), first_name, gender, last_name,
 *   oib, phone, row_number
 *
 * Blank / whitespace → null. Digest = SHA-256 hex of UTF-8 canonical text.
 *
 * See: IMPORT_1_6_INTERFACE.md, docs/migrations/members-import-1-6-rpc-notes.md
 */

import { createHash, randomUUID } from "node:crypto";

import type { ImportRunId } from "./types";

export type { ImportRunId };

/** First-release row cap for import_members_batch (matches SQL draft). */
export const IMPORT_MEMBERS_BATCH_MAX_ROWS = 500;

/**
 * Opaque server-side run id (UUID v4). Generate once per confirm attempt when
 * writes are enabled; pass the same id on retry so the bulk RPC can no-op or
 * return the prior outcome.
 */
export function createImportRunId(): ImportRunId {
  return randomUUID();
}

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** True when `value` looks like a UUID v4 ImportRunId. */
export function isValidImportRunId(value: string): boolean {
  return typeof value === "string" && UUID_V4_RE.test(value);
}

/**
 * Stable identity document for a future persist attempt.
 * clubId must be server-derived (never trust client club identifiers).
 */
export type ImportRunIdentity = {
  runId: ImportRunId;
  clubId: string;
  /**
   * SHA-256 hex of the canonical batch document (see module header).
   * Same fingerprint + same runId ⇒ safe retry candidate.
   */
  payloadFingerprint: string | null;
};

/** Legacy 1.4 row-number + identity-key fingerprint input (still supported). */
export type ImportRunFingerprintInput = {
  clubId: string;
  /** 1-based source row numbers included in this run (sorted). */
  eligibleRowNumbers: readonly number[];
  /**
   * Optional per-row identity snippets (normalized oib / external_code).
   * Do not pass raw PII beyond what the persist path already holds.
   */
  rowIdentityKeys?: ReadonlyArray<{
    rowNumber: number;
    oib: string | null;
    external_code: string | null;
  }>;
};

/**
 * One RPC row for server-side fingerprint recompute.
 * Optional family_contact_email for Agent 1 compatibility.
 */
export type ImportBatchFingerprintRow = {
  row_number: number;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  family_contact_email?: string | null;
  phone: string | null;
  date_of_birth: string | null;
  external_code: string | null;
  oib: string | null;
  gender: string | null;
  address: string | null;
};

function blankToNull(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function lowerOrNull(value: string | null | undefined): string | null {
  const v = blankToNull(value);
  return v == null ? null : v.toLowerCase();
}

/**
 * Postgres jsonb object key order: shorter keys first, then byte order.
 * Confirmed against jsonb::text (not alphabetical-only).
 */
export function comparePostgresJsonbKeys(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Stable JSON.stringify with Postgres jsonb key order (compact, no spaces).
 * Prefer toPostgresJsonbText for RPC fingerprint parity with SQL.
 */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

function sortKeysDeep(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort(comparePostgresJsonbKeys)) {
    sorted[key] = sortKeysDeep(obj[key]);
  }
  return sorted;
}

/**
 * Mimic PostgreSQL jsonb::text formatting so app fingerprints match
 * encode(digest(convert_to(canonical::text, 'UTF8'), 'sha256'), 'hex'):
 * length-then-bytes key order, ": " / ", " spacing, JSON string escaping.
 */
export function toPostgresJsonbText(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "null";
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => toPostgresJsonbText(item)).join(", ")}]`;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const parts = Object.keys(obj)
      .sort(comparePostgresJsonbKeys)
      .map((key) => `${JSON.stringify(key)}: ${toPostgresJsonbText(obj[key])}`);
    return `{${parts.join(", ")}}`;
  }
  return "null";
}

/**
 * Normalize one batch row for fingerprinting (canonical field set).
 */
export function normalizeImportBatchFingerprintRow(
  row: ImportBatchFingerprintRow
): Record<string, string | number | null> {
  return {
    address: blankToNull(row.address),
    date_of_birth: blankToNull(row.date_of_birth),
    email: lowerOrNull(row.email),
    external_code: blankToNull(row.external_code),
    family_contact_email: lowerOrNull(row.family_contact_email ?? null),
    first_name: blankToNull(row.first_name),
    gender: blankToNull(row.gender),
    last_name: blankToNull(row.last_name),
    oib: blankToNull(row.oib),
    phone: blankToNull(row.phone),
    row_number: row.row_number,
  };
}

/**
 * Canonical document the SQL RPC hashes. Server recomputes this from p_rows.
 */
export function buildCanonicalImportBatchDocument(params: {
  clubId: string;
  rows: readonly ImportBatchFingerprintRow[];
}): {
  clubId: string;
  rows: Array<Record<string, string | number | null>>;
  v: 1;
} {
  const rows = [...params.rows]
    .map(normalizeImportBatchFingerprintRow)
    .sort((a, b) => Number(a.row_number) - Number(b.row_number));

  return {
    clubId: params.clubId,
    rows,
    v: 1,
  };
}

/**
 * Server-side recompute: SHA-256 hex of the canonical batch document.
 * Must match public.import_members_batch fingerprint logic in the 1.6 draft
 * (hash of Postgres jsonb::text via toPostgresJsonbText).
 */
export function recomputeImportBatchFingerprint(params: {
  clubId: string;
  rows: readonly ImportBatchFingerprintRow[];
}): string {
  const canonical = buildCanonicalImportBatchDocument(params);
  return createHash("sha256")
    .update(toPostgresJsonbText(canonical), "utf8")
    .digest("hex");
}

/**
 * Verify a client fingerprint against a server recompute (fail closed).
 */
export function verifyImportBatchFingerprint(params: {
  clubId: string;
  rows: readonly ImportBatchFingerprintRow[];
  clientFingerprint: string;
}): { ok: true; fingerprint: string } | { ok: false; expected: string; received: string } {
  const expected = recomputeImportBatchFingerprint({
    clubId: params.clubId,
    rows: params.rows,
  });
  const received = (params.clientFingerprint ?? "").trim().toLowerCase();
  if (received !== expected) {
    return { ok: false, expected, received };
  }
  return { ok: true, fingerprint: expected };
}

/**
 * Build a deterministic fingerprint for retry detection (legacy 1.4 shape).
 * Prefer recomputeImportBatchFingerprint for RPC live path.
 * Pure / side-effect free — does not write to the database.
 */
export function buildImportPayloadFingerprint(
  input: ImportRunFingerprintInput
): string {
  const rowNumbers = [...input.eligibleRowNumbers].sort((a, b) => a - b);
  const keys = [...(input.rowIdentityKeys ?? [])]
    .map((k) => ({
      rowNumber: k.rowNumber,
      oib: k.oib?.trim() || null,
      external_code: k.external_code?.trim() || null,
    }))
    .sort((a, b) => a.rowNumber - b.rowNumber);

  const canonical = JSON.stringify({
    clubId: input.clubId,
    rowNumbers,
    keys,
  });

  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Assemble a run identity record for callers that will later persist
 * `member_import_runs` (draft schema only — not applied this milestone).
 */
export function createImportRunIdentity(params: {
  clubId: string;
  runId?: ImportRunId;
  fingerprintInput?: ImportRunFingerprintInput;
  /** Preferred 1.6 batch fingerprint input (takes precedence when set). */
  batchRows?: readonly ImportBatchFingerprintRow[];
}): ImportRunIdentity {
  const runId = params.runId ?? createImportRunId();

  let payloadFingerprint: string | null = null;
  if (params.batchRows) {
    payloadFingerprint = recomputeImportBatchFingerprint({
      clubId: params.clubId,
      rows: params.batchRows,
    });
  } else if (params.fingerprintInput) {
    payloadFingerprint = buildImportPayloadFingerprint(params.fingerprintInput);
  }

  return {
    runId,
    clubId: params.clubId,
    payloadFingerprint,
  };
}

/**
 * Whether a retry may reuse a prior run outcome.
 * Same club + same runId + matching fingerprint (when both present).
 * Does not consult the database — caller compares against stored run rows.
 */
export function isSameImportRunAttempt(
  prior: ImportRunIdentity,
  next: ImportRunIdentity
): boolean {
  if (prior.clubId !== next.clubId) return false;
  if (prior.runId !== next.runId) return false;
  if (prior.payloadFingerprint == null || next.payloadFingerprint == null) {
    // Without fingerprints, runId + clubId alone identify the attempt.
    return true;
  }
  return prior.payloadFingerprint === next.payloadFingerprint;
}

/**
 * True when a replay must be rejected because fingerprints diverge.
 * (Both sides must present a fingerprint.)
 */
export function isImportFingerprintMismatch(
  prior: ImportRunIdentity,
  next: ImportRunIdentity
): boolean {
  if (prior.clubId !== next.clubId || prior.runId !== next.runId) {
    return false;
  }
  if (prior.payloadFingerprint == null || next.payloadFingerprint == null) {
    return false;
  }
  return prior.payloadFingerprint !== next.payloadFingerprint;
}
