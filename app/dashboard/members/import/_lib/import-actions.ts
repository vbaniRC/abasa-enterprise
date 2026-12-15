"use server";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";

import { executeMemberImport } from "./execute";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportExecutionResult,
  type ImportRow,
} from "./types";

export type RunMemberImportDryRunResult =
  | { ok: true; result: ImportExecutionResult }
  | { ok: false; message: string };

const MAX_SELECTED_ROWS_JSON_CHARS = 2_000_000;

/**
 * Club-manager dry-run for Members Import 1.0.
 *
 * Authz: getDashboardAccess → canManageClub + server clubId.
 * Client-supplied club identifiers inside the payload are ignored.
 * Never persists while IMPORT_PRODUCTION_WRITES_ENABLED is false.
 */
export async function runMemberImportDryRun(
  selectedRowsJson: string
): Promise<RunMemberImportDryRunResult> {
  const access = await getDashboardAccess();

  if (!access.canManageClub || !access.clubId) {
    return {
      ok: false,
      message: "You do not have permission to import members for this club.",
    };
  }

  // Server-resolved club only — never trust a client club_id for authz/writes.
  const clubId = access.clubId;

  if (typeof selectedRowsJson !== "string") {
    return { ok: false, message: "Invalid import payload." };
  }

  if (selectedRowsJson.length > MAX_SELECTED_ROWS_JSON_CHARS) {
    return { ok: false, message: "Import payload is too large." };
  }

  let rows: ImportRow[];
  try {
    const parsed: unknown = JSON.parse(selectedRowsJson);
    if (!Array.isArray(parsed)) {
      return { ok: false, message: "Import payload must be a JSON array of rows." };
    }
    rows = parsed as ImportRow[];
  } catch {
    return { ok: false, message: "Import payload is not valid JSON." };
  }

  // Belt-and-suspenders with execute.ts: flag is always false this milestone.
  void IMPORT_PRODUCTION_WRITES_ENABLED;

  const result = executeMemberImport({
    clubId,
    rows,
    mode: "dry_run",
  });

  // Aggregate-only log; no PII.
  console.info("[members-import] runMemberImportDryRun", {
    clubIdPresent: Boolean(clubId),
    persisted: result.persisted,
    imported: result.imported,
    skipped: result.skipped,
    failed: result.failed,
    needsReview: result.needsReview,
  });

  return { ok: true, result };
}
