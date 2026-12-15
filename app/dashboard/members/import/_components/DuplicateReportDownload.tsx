"use client";

/**
 * Thin client helper for Members Import 1.3 duplicate review XLSX download.
 * Agent 2 / 4 can mount this or call downloadDuplicateReviewReport directly.
 */

import { useState } from "react";

import { buildDuplicateReviewReport } from "@/app/dashboard/members/import/_lib/duplicate-report";
import type { ImportRow } from "@/app/dashboard/members/import/_lib/types";

const DEFAULT_FILENAME = "abasa-duplicate-review.xlsx";
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Build the report blob and trigger a browser download. */
export async function downloadDuplicateReviewReport(
  rows: ImportRow[],
  filename: string = DEFAULT_FILENAME
): Promise<void> {
  const bytes = await buildDuplicateReviewReport(rows);
  // Copy into a fresh ArrayBuffer-backed Uint8Array for BlobPart typing.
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

type DuplicateReportDownloadProps = {
  rows: ImportRow[];
  filename?: string;
  disabled?: boolean;
  className?: string;
  label?: string;
};

export function DuplicateReportDownload({
  rows,
  filename = DEFAULT_FILENAME,
  disabled = false,
  className,
  label = "Download duplicate report",
}: DuplicateReportDownloadProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    if (disabled || busy) return;
    setBusy(true);
    setError(null);
    try {
      await downloadDuplicateReviewReport(rows, filename);
    } catch {
      setError("Could not build the duplicate report.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={disabled || busy || rows.length === 0}
        aria-busy={busy}
      >
        {busy ? "Preparing report…" : label}
      </button>
      {error ? (
        <p role="alert" className="mt-1 text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
