"use client";

/**
 * Thin client helper for Members Import 1.4 execution summary XLSX download.
 * Agent 5 can mount this or call downloadExecutionReport directly from the wizard.
 */

import { buildExecutionReport } from "@/app/dashboard/members/import/_lib/execution-report";
import type {
  ImportExecutionResult,
  ImportRow,
} from "@/app/dashboard/members/import/_lib/types";

const DEFAULT_FILENAME = "abasa-import-execution-report.xlsx";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Build the report blob and trigger a browser download. */
export async function downloadExecutionReport(
  result: ImportExecutionResult,
  rows: ImportRow[],
  filename: string = DEFAULT_FILENAME
): Promise<void> {
  const bytes = await buildExecutionReport(result, rows);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: XLSX_MIME });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** CSV summary of a committed LIVE import. Contains the run id and saved count. */
export function downloadLiveImportSummary(input: {
  runId: string;
  importedCount: number | null;
}): void {
  const count =
    input.importedCount == null ? "" : String(input.importedCount);
  const body = `run_id,imported_count\n${input.runId},${count}\n`;
  const blob = new Blob([body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "abasa-import-result.csv";
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
