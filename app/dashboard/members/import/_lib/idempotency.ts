/**
 * Members Import 1.4 — import-run identity helpers (pure; no DB writes).
 *
 * When production writes are eventually enabled, each confirm→persist attempt
 * should carry a stable `ImportRunId` so retries can be recognized via
 * `member_import_runs` (see docs/migrations/members-import-1-4-bulk-rpc-draft.sql).
 *
 * IMPORT_PRODUCTION_WRITES_ENABLED remains false — these helpers only mint and
 * document run identity; they never insert members or touch Supabase.
 *
 * See: IMPORT_1_4_INTERFACE.md
 */

import { createHash, randomUUID } from "node:crypto";

import type { ImportRunId } from "./types";

export type { ImportRunId };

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
   * Optional SHA-256 hex of a canonical payload summary (row numbers +
   * identity keys). Same fingerprint + same runId ⇒ safe retry candidate.
   */
  payloadFingerprint: string | null;
};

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
 * Build a deterministic fingerprint for retry detection.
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
}): ImportRunIdentity {
  const runId = params.runId ?? createImportRunId();
  const payloadFingerprint = params.fingerprintInput
    ? buildImportPayloadFingerprint(params.fingerprintInput)
    : null;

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
