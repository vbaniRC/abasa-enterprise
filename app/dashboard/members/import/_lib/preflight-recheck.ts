/**
 * Members Import 1.4 — server preflight recheck before any future persist.
 *
 * Re-runs duplicate classification against a fresh club roster immediately
 * before execute/persist. Fail-closed when the roster load was incomplete
 * (truncated / count mismatch / capped) — same posture as
 * `loadImportExistingMembers` in import-actions.ts.
 *
 * HARD RULES
 * ----------
 * - Soft email alone never makes a row EXACT_MATCH or eligible for insert.
 * - Never auto-merge / auto-update existing members.
 * - Only selected NEW rows (plannedAction import_as_new) stay eligible.
 * - Pure functions — no DB / network I/O.
 *
 * See: IMPORT_1_4_INTERFACE.md
 */

import {
  classifyImportRows,
  type DuplicateClassification,
  type ExistingMemberCandidate,
} from "./duplicates";
import type {
  DuplicateClass,
  ImportRow,
  PreflightRecheckResult,
  ValidationIssue,
} from "./types";

/** Minimal row shape needed for server-side recheck (subset of ImportRow). */
export type PreflightRecheckRow = Pick<
  ImportRow,
  "rowNumber" | "selected" | "mapped" | "issues"
>;

export type RecheckImportRowsOptions = {
  /**
   * Fail-closed when false. Callers must pass false when
   * `loadImportExistingMembers` failed, truncated, or count-mismatched.
   */
  rosterComplete: boolean;
};

function reasonForBlockedClass(
  cls: DuplicateClass,
  plannedAction: DuplicateClassification["plannedAction"]
): string {
  switch (cls) {
    case "EXACT_MATCH":
      return "Blocked: exact match against club roster (no auto-merge/update).";
    case "NEEDS_REVIEW":
      return "Blocked: needs review before import.";
    case "INVALID":
      return "Blocked: validation errors.";
    case "POSSIBLE_DUPLICATE":
      return "Blocked: possible duplicate (soft signals only — not eligible as new).";
    case "NEW":
      if (plannedAction === "update_existing_unavailable") {
        return "Blocked: update-existing is unavailable (never auto-update).";
      }
      return `Blocked: planned action is ${plannedAction} (not import_as_new).`;
    default: {
      const _exhaustive: never = cls;
      return _exhaustive;
    }
  }
}

/**
 * Re-classify import rows against a fresh club roster.
 *
 * Eligible = selected + classification NEW + plannedAction import_as_new.
 * Soft email / phone matches alone never become EXACT_MATCH (enforced by
 * `classifyImportRows`); those land in POSSIBLE_DUPLICATE and stay blocked.
 * Unselected rows are excluded from eligible (not listed as blocked).
 */
export function recheckImportRows(
  rows: ReadonlyArray<PreflightRecheckRow>,
  existingMembers: ExistingMemberCandidate[],
  options: RecheckImportRowsOptions
): PreflightRecheckResult {
  if (!options.rosterComplete) {
    const blockedRows = rows.map((row) => ({
      rowNumber: row.rowNumber,
      reason:
        "Roster incomplete or truncated — fail-closed; duplicate detection refused.",
    }));
    return {
      ok: false,
      rosterComplete: false,
      blockedRows,
      eligibleRowNumbers: [],
    };
  }

  const classificationInputs = rows.map((row) => ({
    ...row.mapped,
    issues: row.issues as ValidationIssue[],
    rowNumber: row.rowNumber,
  }));

  const classifications = classifyImportRows(
    classificationInputs,
    existingMembers
  );

  const blockedRows: PreflightRecheckResult["blockedRows"] = [];
  const eligibleRowNumbers: number[] = [];

  rows.forEach((row, index) => {
    // Unselected rows are never eligible (operator choice).
    if (!row.selected) {
      return;
    }

    const classification = classifications[index];
    const cls = classification.class;
    const planned = classification.plannedAction;

    // Only NEW + import_as_new may proceed. Never auto-merge / auto-update.
    const eligible =
      cls === "NEW" && planned === "import_as_new";

    if (!eligible) {
      blockedRows.push({
        rowNumber: row.rowNumber,
        reason: reasonForBlockedClass(cls, planned),
      });
      return;
    }

    eligibleRowNumbers.push(row.rowNumber);
  });

  eligibleRowNumbers.sort((a, b) => a - b);

  return {
    ok: true,
    rosterComplete: true,
    blockedRows,
    eligibleRowNumbers,
  };
}
