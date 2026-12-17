/**
 * Members Import 1.4 — execution summary XLSX report (Agent 4).
 *
 * Builds a privacy-safe workbook from ImportExecutionResult + ImportRow[].
 * Columns: display name + row number + status only (no full OIB, email, phone).
 * Formula injection: sanitize leading =+-@| via sanitizeReportCell.
 */

import ExcelJS from "exceljs";

import { sanitizeReportCell } from "./duplicate-report";
import { sanitizeImportClientMessage } from "./import-error-text";
import type { ImportExecutionResult, ImportRow } from "./types";

export type ExecutionReportSummary = {
  mode: ImportExecutionResult["mode"];
  persisted: boolean;
  imported: number;
  skipped: number;
  failed: number;
  needsReview: number;
  dryRunRows: number;
  totalRowResults: number;
};

type RowStatus = ImportExecutionResult["rowResults"][number]["status"];

/**
 * Human-readable status for the report.
 * Never labels non-persisted outcomes as IMPORTED.
 */
export function executionReportStatusLabel(
  status: RowStatus,
  persisted: boolean
): string {
  switch (status) {
    case "imported":
      return persisted ? "IMPORTED" : "DRY-RUN / Simulated";
    case "dry_run":
      return "DRY-RUN / Simulated";
    case "skipped":
      return "SKIPPED";
    case "failed":
      return "FAILED";
    case "needs_review":
      return "NEEDS_REVIEW";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function summarizeExecutionReport(
  result: ImportExecutionResult
): ExecutionReportSummary {
  let dryRunRows = 0;
  for (const row of result.rowResults) {
    if (row.status === "dry_run") {
      dryRunRows += 1;
    } else if (row.status === "imported" && result.persisted !== true) {
      // Defensive: never treat non-persisted "imported" as a live outcome.
      dryRunRows += 1;
    }
  }

  return {
    mode: result.mode,
    persisted: result.persisted,
    imported: result.imported,
    skipped: result.skipped,
    failed: result.failed,
    needsReview: result.needsReview,
    dryRunRows,
    totalRowResults: result.rowResults.length,
  };
}

function displayNameForRow(row: ImportRow | undefined): string {
  if (!row) return "(unnamed)";
  const parts = [row.mapped.last_name, row.mapped.first_name]
    .map((p) => (p ?? "").trim())
    .filter((p) => p.length > 0);
  return parts.length > 0 ? parts.join(" ") : "(unnamed)";
}

function setTextCell(
  cell: ExcelJS.Cell,
  value: string | number | null | undefined
): void {
  if (value == null) {
    cell.value = "";
    return;
  }
  if (typeof value === "number") {
    cell.value = value;
    return;
  }
  cell.value = sanitizeReportCell(value);
}

/**
 * Build a privacy-safe execution summary workbook.
 * Sheets: Summary (aggregates + simulated flag), Row results (name + row + status).
 */
export function buildExecutionReport(
  result: ImportExecutionResult,
  rows: ImportRow[]
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ABASA Members Import";
  workbook.created = new Date();

  const summary = summarizeExecutionReport(result);
  const byRowNumber = new Map(rows.map((row) => [row.rowNumber, row]));

  const summarySheet = workbook.addWorksheet("Summary");
  summarySheet.columns = [{ width: 28 }, { width: 48 }];
  const summaryHeader = summarySheet.addRow(["Field", "Value"]);
  summaryHeader.font = { bold: true };

  const summaryRows: Array<[string, string | number]> = [
    ["Mode", summary.mode],
    ["Persisted", summary.persisted ? "yes" : "no"],
    [
      "Outcome labeling",
      summary.persisted
        ? "Live outcomes (IMPORTED allowed)"
        : "Simulated / dry-run — never labeled as IMPORTED",
    ],
    ["Would import (aggregate)", summary.imported],
    ["Skipped", summary.skipped],
    ["Failed", summary.failed],
    ["Needs review", summary.needsReview],
    ["DRY-RUN / Simulated rows", summary.dryRunRows],
    ["Total row results", summary.totalRowResults],
    ["Message", sanitizeImportClientMessage(result.message)],
  ];

  for (const [field, value] of summaryRows) {
    const excelRow = summarySheet.addRow([field, value]);
    setTextCell(excelRow.getCell(1), field);
    if (typeof value === "number") {
      excelRow.getCell(2).value = value;
    } else {
      setTextCell(excelRow.getCell(2), value);
    }
  }

  const detailSheet = workbook.addWorksheet("Row results");
  const headers = ["Source row number", "Member display name", "Status"];
  detailSheet.addRow(headers);
  detailSheet.getRow(1).font = { bold: true };
  detailSheet.columns = [{ width: 16 }, { width: 28 }, { width: 22 }];

  for (const rowResult of result.rowResults) {
    const source = byRowNumber.get(rowResult.rowNumber);
    const name = displayNameForRow(source);
    const status = executionReportStatusLabel(
      rowResult.status,
      result.persisted
    );

    const excelRow = detailSheet.addRow([
      rowResult.rowNumber,
      name,
      status,
    ]);
    excelRow.getCell(1).value = rowResult.rowNumber;
    setTextCell(excelRow.getCell(2), name);
    setTextCell(excelRow.getCell(3), status);
  }

  return workbook.xlsx.writeBuffer().then((buffer) => {
    if (buffer instanceof Uint8Array) {
      return new Uint8Array(buffer);
    }
    return new Uint8Array(buffer as ArrayBuffer);
  });
}
