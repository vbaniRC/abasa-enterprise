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
 * - Dry-run / execute MUST use `prepareImportRowsForExecute` so outcomes
 *   follow the recheck (not stale client plannedAction values).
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
  PlannedAction,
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

function runRecheck(
  rows: ReadonlyArray<PreflightRecheckRow>,
  existingMembers: ExistingMemberCandidate[],
  options: RecheckImportRowsOptions
): {
  preflight: PreflightRecheckResult;
  classifications: DuplicateClassification[] | null;
  eligibleByIndex: boolean[] | null;
} {
  if (!options.rosterComplete) {
    const blockedRows = rows.map((row) => ({
      rowNumber: row.rowNumber,
      reason:
        "Roster incomplete or truncated — fail-closed; duplicate detection refused.",
    }));
    return {
      preflight: {
        ok: false,
        rosterComplete: false,
        blockedRows,
        eligibleRowNumbers: [],
      },
      classifications: null,
      eligibleByIndex: null,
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
  /** Parallel to `rows` — eligibility is index-based (not rowNumber keyed). */
  const eligibleByIndex: boolean[] = rows.map(() => false);

  rows.forEach((row, index) => {
    if (!row.selected) {
      return;
    }

    const classification = classifications[index]!;
    const cls = classification.class;
    const planned = classification.plannedAction;
    const hasError = row.issues.some((issue) => issue.severity === "error");
    // Parent plan status is intentionally ignored (member-only Import 1.7).
    const eligible =
      cls === "NEW" && planned === "import_as_new" && !hasError;

    if (!eligible) {
      blockedRows.push({
        rowNumber: row.rowNumber,
        reason: hasError
          ? "Blocked: validation errors."
          : reasonForBlockedClass(cls, planned),
      });
      return;
    }

    eligibleByIndex[index] = true;
    eligibleRowNumbers.push(row.rowNumber);
  });

  eligibleRowNumbers.sort((a, b) => a - b);

  return {
    preflight: {
      ok: true,
      rosterComplete: true,
      blockedRows,
      eligibleRowNumbers,
    },
    classifications,
    eligibleByIndex,
  };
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
  return runRecheck(rows, existingMembers, options).preflight;
}

/**
 * Apply a fresh club-roster recheck onto ImportRow copies so execute / persist
 * planning use server classifications — not stale client plannedAction values.
 *
 * Blocked selected rows keep `selected: true` but get the rechecked
 * duplicateClass / plannedAction / matches / transparency (never import_as_new).
 * Eligible rows are refreshed to NEW + import_as_new from the server recheck.
 */
export function prepareImportRowsForExecute(
  rows: readonly ImportRow[],
  existingMembers: ExistingMemberCandidate[],
  options: RecheckImportRowsOptions
): { preflight: PreflightRecheckResult; rows: ImportRow[] } {
  const { preflight, classifications, eligibleByIndex } = runRecheck(
    rows,
    existingMembers,
    options
  );

  if (!classifications || !eligibleByIndex) {
    return { preflight, rows: rows.map((row) => ({ ...row })) };
  }

  const prepared: ImportRow[] = rows.map((row, index) => {
    const classification = classifications[index]!;
    if (!row.selected) {
      return {
        ...row,
        duplicateClass: classification.class,
        plannedAction: classification.plannedAction,
        matches: classification.matches,
        duplicateTransparency: classification.transparency,
      };
    }

    // Index-based eligibility — never key by rowNumber (duplicates in JSON).
    if (eligibleByIndex[index]) {
      return {
        ...row,
        duplicateClass: "NEW",
        plannedAction: "import_as_new" satisfies PlannedAction,
        matches: classification.matches,
        duplicateTransparency: classification.transparency,
      };
    }

    const planned: PlannedAction =
      classification.plannedAction === "import_as_new"
        ? "review_existing"
        : classification.plannedAction;

    return {
      ...row,
      duplicateClass: classification.class,
      plannedAction: planned,
      matches: classification.matches,
      duplicateTransparency: classification.transparency,
    };
  });

  return { preflight, rows: prepared };
}

/** Fail closed when the client payload repeats source row numbers. */
export function findDuplicateImportRowNumbers(
  rows: ReadonlyArray<{ rowNumber: number }>
): number[] {
  const seen = new Set<number>();
  const dupes = new Set<number>();
  for (const row of rows) {
    if (seen.has(row.rowNumber)) dupes.add(row.rowNumber);
    else seen.add(row.rowNumber);
  }
  return Array.from(dupes).sort((a, b) => a - b);
}
