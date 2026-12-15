/**
 * Members Import 1.0 — dry-run / disabled production execution.
 *
 * SECURITY / LIMITATIONS
 * ----------------------
 * - IMPORT_PRODUCTION_WRITES_ENABLED is false: no inserts/updates to
 *   public.members or public.parents. persisted is always false.
 * - Idempotency: public.members has neither oib nor external_code columns, so
 *   we cannot key re-imports safely. Strong idempotency is unavailable; this
 *   module therefore refuses any persisted=true result.
 * - Update-existing is unavailable (plannedAction update_existing_unavailable).
 * - Parents are never inserted in this milestone (parentPlan stays deferred).
 * - Never log PII (names, emails, OIB, phones, addresses).
 * - club_id used for any future write path must come from server auth
 *   (see import-actions.ts); client-supplied clubId is ignored for authz.
 */

import { MEMBERS_IDENTITY_COLUMNS_ENABLED } from "../../_lib/schema-extension";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportExecutionMode,
  type ImportExecutionRequest,
  type ImportExecutionResult,
  type ImportRow,
  type PlannedAction,
} from "./types";

function idempotencyLimitationMessage(): string {
  if (!MEMBERS_IDENTITY_COLUMNS_ENABLED) {
    return "Strong idempotency unavailable: members schema lacks oib and external_code columns.";
  }
  return "Identity columns enabled: oib/external_code available for future idempotency (writes still gated separately).";
}

const PRODUCTION_WRITES_DISABLED =
  "Production member import writes are disabled (IMPORT_PRODUCTION_WRITES_ENABLED=false).";

const PARENTS_NOT_INSERTED =
  "Parent rows are not inserted in Import 1.0; parent linking stays deferred.";

const UPDATE_EXISTING_UNAVAILABLE =
  "Update-existing is unavailable in this milestone.";

type Counter = "imported" | "skipped" | "failed" | "needsReview";

type RowClassification = {
  status: ImportExecutionResult["rowResults"][number]["status"];
  counter: Counter;
  detail?: string;
};

function resolveSafeMode(requested: ImportExecutionMode): ImportExecutionMode {
  if (!IMPORT_PRODUCTION_WRITES_ENABLED) {
    return requested === "disabled_production"
      ? "disabled_production"
      : "dry_run";
  }
  // Import writes still have no persist implementation in this milestone.
  // Without identity columns, strong idempotency is also unavailable.
  void MEMBERS_IDENTITY_COLUMNS_ENABLED;
  return "dry_run";
}

function rowHasBlockingErrors(row: ImportRow): boolean {
  return (
    row.duplicateClass === "INVALID" ||
    row.issues.some((issue) => issue.severity === "error")
  );
}

function classifyRow(row: ImportRow): RowClassification {
  if (!row.selected) {
    return {
      status: "skipped",
      counter: "skipped",
      detail: "Row not selected for import.",
    };
  }

  if (rowHasBlockingErrors(row)) {
    return {
      status: "failed",
      counter: "failed",
      detail: "Row failed validation and was not imported.",
    };
  }

  switch (row.plannedAction) {
    case "import_as_new":
      return {
        status: "dry_run",
        counter: "imported",
        detail: "Would import as new member (dry run; not persisted).",
      };
    case "skip":
      return {
        status: "skipped",
        counter: "skipped",
        detail: "Row planned action is skip.",
      };
    case "review_existing":
      return {
        status: "needs_review",
        counter: "needsReview",
        detail: "Possible duplicate or ambiguous match — needs review.",
      };
    case "update_existing_unavailable":
      return {
        status: "skipped",
        counter: "skipped",
        detail: UPDATE_EXISTING_UNAVAILABLE,
      };
    default: {
      const _exhaustive: never = row.plannedAction;
      void _exhaustive;
      return {
        status: "skipped",
        counter: "skipped",
        detail: "Unrecognized planned action.",
      };
    }
  }
}

/**
 * Simulate member import for the given rows. Never writes to the database.
 *
 * `request.clubId` is accepted for API symmetry with a future write path but
 * is not used for authorization here — callers must resolve club_id via
 * getDashboardAccess / requireUserClubId before invoking this function.
 */
export function executeMemberImport(
  request: ImportExecutionRequest
): ImportExecutionResult {
  const mode = resolveSafeMode(request.mode);
  const rows = request.rows ?? [];

  let imported = 0;
  let skipped = 0;
  let failed = 0;
  let needsReview = 0;

  const rowResults: ImportExecutionResult["rowResults"] = [];

  for (const row of rows) {
    const classification = classifyRow(row);

    switch (classification.counter) {
      case "imported":
        imported += 1;
        break;
      case "skipped":
        skipped += 1;
        break;
      case "failed":
        failed += 1;
        break;
      case "needsReview":
        needsReview += 1;
        break;
      default: {
        const _never: never = classification.counter;
        void _never;
      }
    }

    rowResults.push({
      rowNumber: row.rowNumber,
      status: classification.status,
      detail: classification.detail,
    });
  }

  // Structural guarantee: this milestone never persists.
  // Refuse persisted=true — write flag is false; identity columns gated separately.
  const persisted = false;
  void IMPORT_PRODUCTION_WRITES_ENABLED;
  // request.clubId intentionally unused for authz / writes (server resolves it).
  void request.clubId;

  const message = [
    PRODUCTION_WRITES_DISABLED,
    idempotencyLimitationMessage(),
    PARENTS_NOT_INSERTED,
    UPDATE_EXISTING_UNAVAILABLE,
    `Dry-run summary: ${imported} would-import, ${skipped} skipped, ${failed} failed, ${needsReview} needs review.`,
  ].join(" ");

  // Log only aggregate counts — never row-level PII.
  console.info("[members-import] dry_run complete", {
    mode,
    persisted,
    imported,
    skipped,
    failed,
    needsReview,
    rowCount: rows.length,
  });

  return {
    mode,
    imported,
    skipped,
    failed,
    needsReview,
    persisted,
    message,
    rowResults,
  };
}

/** Exported for tests — documents which planned actions are write-eligible later. */
export function plannedActionAllowsFuturePersist(
  action: PlannedAction
): boolean {
  return action === "import_as_new";
}
