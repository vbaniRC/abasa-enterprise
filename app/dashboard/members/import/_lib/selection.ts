/**
 * Members Import 1.7 — member-only row selection eligibility.
 *
 * Parent plan status (none / deferred / review) must NOT gate member selection.
 * Parents stay out of scope: no parents / members_parents writes, no Auth, no
 * invitations. Parent review remains a visible warning for later follow-up.
 *
 * Defence-in-depth: UI, Confirm sanitization, preflight, and persist all use
 * the same eligibility predicate so a manipulated client cannot slip duplicates
 * or invalid rows into the import payload.
 */

import type {
  DuplicateClass,
  ImportRow,
  PlannedAction,
  ValidationIssue,
} from "./types";

export type MemberImportSelectionInput = {
  duplicateClass: DuplicateClass;
  plannedAction: PlannedAction;
  issues: ReadonlyArray<Pick<ValidationIssue, "severity">>;
};

/**
 * True when a row may be selected for member-only dry-run / import.
 * Parent plan status is intentionally ignored.
 */
export function isMemberImportRowEligible(
  row: MemberImportSelectionInput
): boolean {
  if (row.duplicateClass !== "NEW") return false;
  if (row.plannedAction !== "import_as_new") return false;
  if (row.issues.some((issue) => issue.severity === "error")) return false;
  return true;
}

/** Default checkbox state when the preview is first built. */
export function defaultImportRowSelected(
  row: MemberImportSelectionInput
): boolean {
  return isMemberImportRowEligible(row);
}

/**
 * Force-clear selection on ineligible rows (duplicates / invalid / errors /
 * non-import_as_new). Eligible rows keep their current selected flag.
 */
export function clearIneligibleImportSelection<T extends ImportRow>(
  rows: readonly T[]
): T[] {
  return rows.map((row) =>
    isMemberImportRowEligible(row) ? row : { ...row, selected: false }
  );
}
