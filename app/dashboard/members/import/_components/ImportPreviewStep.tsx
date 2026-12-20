"use client";

import {
  ModuleAlert,
  ModuleChip,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import {
  DuplicateEvidencePanel,
  isDuplicateReviewRow,
} from "@/app/dashboard/members/import/_components/DuplicateEvidencePanel";
import { maskEmail, maskOib } from "@/app/dashboard/members/import/_lib/pipeline";
import { isMemberImportRowEligible } from "@/app/dashboard/members/import/_lib/selection";
import type {
  ImportPreviewSummary,
  ImportRow,
} from "@/app/dashboard/members/import/_lib/types";

export type PreviewFilter = "all" | "valid" | "warnings" | "errors" | "duplicates";

type ImportPreviewStepProps = {
  rows: ImportRow[];
  summary: ImportPreviewSummary;
  filter: PreviewFilter;
  onFilterChange: (filter: PreviewFilter) => void;
  onToggleRow: (rowNumber: number, selected: boolean) => void;
  onToggleAllVisible: (selected: boolean) => void;
  onContinue: () => void;
  onBack: () => void;
  /**
   * Agent 3/4: wire duplicate XLSX export. When omitted, the download control
   * stays hidden (no dynamic import of missing `duplicate-report` module).
   */
  onDownloadDuplicateReport?: () => void;
  hideActions?: boolean;
  fileName?: string | null;
  blockReason?: string | null;
};

const FILTERS: Array<{ id: PreviewFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "valid", label: "Valid" },
  { id: "warnings", label: "Warnings" },
  { id: "errors", label: "Errors" },
  { id: "duplicates", label: "Duplicates" },
];

/** Shared with ImportWizard select-all so filter and toggle stay aligned. */
export function rowMatchesFilter(
  row: ImportRow,
  filter: PreviewFilter
): boolean {
  const hasError = row.issues.some((i) => i.severity === "error");
  const hasWarning =
    row.issues.some((i) => i.severity === "warning") ||
    row.parentPlan.status === "review";
  switch (filter) {
    case "valid":
      return (
        !hasError &&
        row.duplicateClass !== "INVALID" &&
        row.parentPlan.status !== "review"
      );
    case "warnings":
      return hasWarning;
    case "errors":
      return hasError || row.duplicateClass === "INVALID";
    case "duplicates":
      // Include NEEDS_REVIEW with possible/exact for Import 1.3 transparency.
      return (
        row.duplicateClass === "POSSIBLE_DUPLICATE" ||
        row.duplicateClass === "EXACT_MATCH" ||
        row.duplicateClass === "NEEDS_REVIEW"
      );
    default:
      return true;
  }
}

function statusLabel(row: ImportRow): string {
  if (row.duplicateClass === "INVALID") return "Error";
  if (row.duplicateClass === "POSSIBLE_DUPLICATE") return "Duplicate";
  if (row.duplicateClass === "EXACT_MATCH") return "Exact match";
  if (row.duplicateClass === "NEEDS_REVIEW") return "Review";
  if (row.parentPlan.status === "review") return "Parent review";
  if (row.issues.some((i) => i.severity === "warning")) return "Warning";
  return "Valid";
}

function parentHint(row: ImportRow): string | null {
  if (row.parentPlan.status === "none") return null;
  const raw = row.parentPlan.raw?.trim() || null;
  // Show parent names only — never parentPlan.note (may embed email/phone).
  if (row.parentPlan.status === "deferred") {
    return raw ? `${raw} (deferred)` : "Parent deferred";
  }
  // Parent review stays visible; selecting the row still imports the member only.
  return raw
    ? `${raw} (review — member only)`
    : "Parent needs review — member only";
}

function rowDisplayName(row: ImportRow): string {
  return (
    [row.mapped.last_name, row.mapped.first_name].filter(Boolean).join(" ") ||
    ""
  );
}

export function ImportPreviewStep({
  rows,
  summary,
  filter,
  onFilterChange,
  onToggleRow,
  onToggleAllVisible,
  onContinue,
  onBack,
  onDownloadDuplicateReport,
  hideActions = false,
  fileName = null,
  blockReason = null,
}: ImportPreviewStepProps) {
  const visible = rows.filter((row) => rowMatchesFilter(row, filter));
  const selectedCount = rows.filter((row) => row.selected).length;
  const visibleSelectable = visible.filter((row) =>
    isMemberImportRowEligible(row)
  );
  const allVisibleSelected =
    visibleSelectable.length > 0 &&
    visibleSelectable.every((row) => row.selected);
  const duplicateReviewCount = rows.filter(isDuplicateReviewRow).length;
  const parentReviewSelected = rows.filter(
    (row) => row.selected && row.parentPlan.status === "review"
  ).length;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 3</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">
          Preview &amp; select
        </h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          These are the rows from{" "}
          <span className="font-semibold text-heading">
            {fileName || "the uploaded file"}
          </span>
          , using the columns you confirmed. OIB values are masked. Valid New candidates are selected by default. Duplicate and invalid rows stay excluded.
        </p>
      </div>

      {blockReason ? (
        <ModuleAlert tone="warning">{blockReason}</ModuleAlert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.totalRows} total</p>
          <p className="mt-1">Rows in file</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.validRows} valid</p>
          <p className="mt-1">{summary.invalidRows} invalid</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">
            {summary.possibleDuplicates} duplicates
          </p>
          <p className="mt-1">{summary.warningRows} with warnings</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{selectedCount} selected</p>
          <p className="mt-1">{summary.readyToImport} ready to import</p>
        </ModuleChip>
      </div>

      {summary.schemaUnsupportedFieldCount > 0 ? (
        <ModuleAlert tone="warning">
          Some source fields (code, OIB, gender, address) cannot be persisted
          without a schema migration — kept for preview only.
        </ModuleAlert>
      ) : null}

      {summary.parentReviewRows > 0 ? (
        <ModuleAlert tone="warning">
          {summary.parentReviewRows} row
          {summary.parentReviewRows === 1 ? "" : "s"} marked Parent review.
          Selecting them imports the <span className="font-semibold">member only</span>
          {parentReviewSelected > 0
            ? ` (${parentReviewSelected} currently selected)`
            : ""}
          . Parent records, Auth users, and invitations are not created.
        </ModuleAlert>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex flex-wrap gap-2"
          role="tablist"
          aria-label="Preview filters"
        >
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={active ? ui.btnPrimary : ui.btnSecondary}
                onClick={() => onFilterChange(item.id)}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Agent 3/4: show only when wizard wires onDownloadDuplicateReport. */}
        {onDownloadDuplicateReport ? (
          <button
            type="button"
            className={ui.btnSecondary}
            onClick={onDownloadDuplicateReport}
            disabled={duplicateReviewCount === 0}
          >
            Download duplicate report
          </button>
        ) : null}
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead className={ui.thead}>
            <tr>
              <th className={ui.th} scope="col">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    disabled={visibleSelectable.length === 0}
                    onChange={(event) =>
                      onToggleAllVisible(event.target.checked)
                    }
                    aria-label="Select all visible eligible rows"
                  />
                  <span className="sr-only">Select</span>
                </label>
              </th>
              <th className={ui.th} scope="col">
                Row
              </th>
              <th className={ui.th} scope="col">
                Name
              </th>
              <th className={ui.th} scope="col">
                Code
              </th>
              <th className={ui.th} scope="col">
                DOB
              </th>
              <th className={ui.th} scope="col">
                OIB
              </th>
              <th className={ui.th} scope="col">
                Email
              </th>
              <th className={ui.th} scope="col">
                Status
              </th>
              <th className={ui.th} scope="col">
                Parents
              </th>
              <th className={ui.th} scope="col">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr className={ui.tr}>
                <td className={ui.td} colSpan={10}>
                  No rows match this filter.
                </td>
              </tr>
            ) : (
              visible.map((row) => {
                const name = rowDisplayName(row);
                const showEvidence = isDuplicateReviewRow(row);
                const selectable = isMemberImportRowEligible(row);
                return (
                  <tr key={row.rowNumber} className={ui.tr}>
                    <td className={ui.td}>
                      <input
                        type="checkbox"
                        checked={row.selected}
                        disabled={!selectable}
                        onChange={(event) =>
                          onToggleRow(row.rowNumber, event.target.checked)
                        }
                        aria-label={
                          selectable
                            ? `Select row ${row.rowNumber}`
                            : `Row ${row.rowNumber} is not eligible for member import`
                        }
                        title={
                          selectable
                            ? undefined
                            : "Only New candidates without validation errors can be selected"
                        }
                      />
                    </td>
                    <td className={ui.td}>{row.rowNumber}</td>
                    <td className={ui.td}>{name || "—"}</td>
                    <td className={ui.td}>{row.mapped.external_code ?? "—"}</td>
                    <td className={ui.td}>{row.mapped.date_of_birth ?? "—"}</td>
                    <td className={ui.td}>{maskOib(row.mapped.oib)}</td>
                    <td className={ui.td}>{maskEmail(row.mapped.email)}</td>
                    <td className={`${ui.td} min-w-[10rem]`}>
                      <div className="flex flex-col gap-1">
                        <span>{statusLabel(row)}</span>
                        {row.issues
                          .filter(
                            (issue) =>
                              issue.severity === "error" ||
                              issue.severity === "warning"
                          )
                          .map((issue) => (
                            <p
                              key={issue.code}
                              className={
                                issue.severity === "error"
                                  ? "text-sm text-danger"
                                  : "text-sm text-warning"
                              }
                            >
                              {issue.message}
                            </p>
                          ))}
                        {showEvidence ? (
                          <DuplicateEvidencePanel
                            row={row}
                            displayName={name || undefined}
                          />
                        ) : null}
                      </div>
                    </td>
                    <td className={ui.td}>{parentHint(row) ?? "—"}</td>
                    <td className={ui.td}>{row.plannedAction}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {hideActions ? null : (
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
        <button type="button" className={ui.btnSecondary} onClick={onBack}>
          Back
        </button>
        <button
          type="button"
          className={ui.btnPrimary}
          disabled={selectedCount === 0}
          onClick={onContinue}
        >
          Continue with {selectedCount} selected
        </button>
      </div>
      )}
    </div>
  );
}
