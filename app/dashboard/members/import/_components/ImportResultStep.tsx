"use client";

import Link from "next/link";

import { ModuleAlert, ModuleChip, ui } from "@/app/dashboard/_components/ModuleShell";
import { sanitizeImportClientMessage } from "@/app/dashboard/members/import/_lib/import-error-text";
import { MANAGER_LIVE_CONFIRMATION } from "@/app/dashboard/members/import/_lib/manager-import-authorization";
import type { LiveImportPresentation } from "@/app/dashboard/members/import/_lib/live-import-ui";
import type { ImportExecutionResult } from "@/app/dashboard/members/import/_lib/types";

type RowStatus = ImportExecutionResult["rowResults"][number]["status"];

type ImportResultStepProps = {
  result: ImportExecutionResult | null;
  onStartOver: () => void;
  /** Returns to manual resolution without clearing wizard-session decisions. */
  onBackToResolution?: () => void;
  /**
   * Agent 5 / download wiring: when omitted, the execution report control stays hidden.
   */
  onDownloadExecutionReport?: () => void;
  hideActions?: boolean;
  liveOutcome?: LiveImportPresentation | null;
  onRetryLiveImport?: () => void;
  /**
   * Returns to confirmation after a simulated dry-run.
   * Does not submit an import.
   */
  onReturnToConfirmation?: () => void;
  /** Shown after a successful dry-run. LIVE never starts by itself. */
  managerImportEnabled?: boolean;
  managerConfirmation?: string;
  onManagerConfirmationChange?: (value: string) => void;
  managerPlanReady?: boolean;
  managerLiveAvailable?: boolean;
  onManagerLiveImport?: () => void;
  busy?: boolean;
};

/**
 * Display labels for execution row statuses.
 * Never label dry-run / non-persisted outcomes as IMPORTED.
 */
export function executionStatusLabel(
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

export function ImportResultStep({
  result,
  onStartOver,
  onBackToResolution,
  onDownloadExecutionReport,
  hideActions = false,
  liveOutcome = null,
  onRetryLiveImport,
  onReturnToConfirmation,
  managerImportEnabled = false,
  managerConfirmation = "",
  onManagerConfirmationChange,
  managerPlanReady = false,
  managerLiveAvailable = true,
  onManagerLiveImport,
  busy = false,
}: ImportResultStepProps) {
  if (liveOutcome) {
    const success = liveOutcome.kind === "persisted";
    const label = {
      persisted: "Successfully imported",
      rejected: "Authorisation rejected",
      closed_gate: "Live import unavailable",
      duplicate: "Duplicate",
      failed: "Failed",
      unknown: "Unknown outcome",
    }[liveOutcome.kind];
    return (
      <div className="flex flex-col gap-5">
        <div>
          <p className={ui.kicker}>Step 6</p>
          <h3 className="mt-2 text-xl font-semibold text-heading">{label}</h3>
        </div>
        <ModuleAlert
          tone={
            success ? "success" : liveOutcome.kind === "unknown" ? "warning" : "danger"
          }
        >
          {success || liveOutcome.kind === "unknown"
            ? liveOutcome.message
            : `This is not a successful import. ${liveOutcome.message}`}
        </ModuleAlert>
        {liveOutcome.runId ? (
          <p className="text-sm leading-6 text-content-muted">
            Import run {liveOutcome.runId}
            {liveOutcome.importedCount != null
              ? `. Saved members: ${liveOutcome.importedCount}.`
              : ""}
          </p>
        ) : null}
        {liveOutcome.kind === "unknown" && onRetryLiveImport ? (
          <button
            type="button"
            className={ui.btnSecondary}
            disabled={busy}
            onClick={busy ? undefined : onRetryLiveImport}
          >
            Check the same import again
          </button>
        ) : null}
        {success && onDownloadExecutionReport ? (
          <button
            type="button"
            className={ui.btnSecondary}
            onClick={onDownloadExecutionReport}
          >
            Download execution report
          </button>
        ) : null}
      </div>
    );
  }

  if (!result) return null;
  const simulated = result.persisted !== true;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 6</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">
          {simulated ? "Simulated dry-run result" : "Import result"}
        </h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          {simulated
            ? managerImportEnabled
              ? "Preview complete. No members have been saved."
              : "Summary of what would happen if production writes were enabled. Nothing was persisted — outcomes below are simulated."
            : managerImportEnabled
              ? "These members were saved."
              : "Summary of the import run."}
        </p>
      </div>

      {simulated ? (
        <ModuleAlert tone="success">
          <span className="font-semibold uppercase tracking-[0.16em]">
            Simulated
          </span>
          {" — "}
          {managerImportEnabled
            ? "Preview complete. No members have been saved."
            : "Dry-run complete. persisted=false. Nothing was saved."}
          {managerImportEnabled
            ? " LIVE Import below runs only this reviewed plan, and only after you confirm it."
            : " Rows are never labeled as actually imported."}
        </ModuleAlert>
      ) : managerImportEnabled ? (
        <ModuleAlert tone="success">These members were saved.</ModuleAlert>
      ) : (
        <ModuleAlert tone="danger">
          Unexpected persisted=true — production writes must stay disabled.
        </ModuleAlert>
      )}

      {simulated && managerImportEnabled ? (
        <div className="flex flex-col items-start gap-3">
          <label className="block w-full text-sm text-content">
            <span className="font-semibold text-heading">LIVE Import</span>
            <span className="mt-1 block text-content-muted">
              Type {MANAGER_LIVE_CONFIRMATION} to run the reviewed plan once.
              Nothing is submitted automatically.
            </span>
            <input
              className={`${ui.input} mt-2`}
              value={managerConfirmation}
              onChange={(event) =>
                onManagerConfirmationChange?.(event.target.value)
              }
              autoComplete="off"
              aria-label={`Type ${MANAGER_LIVE_CONFIRMATION}`}
              placeholder={MANAGER_LIVE_CONFIRMATION}
            />
          </label>
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={
              busy ||
              !managerPlanReady ||
              managerLiveAvailable === false ||
              managerConfirmation.trim() !== MANAGER_LIVE_CONFIRMATION
            }
            onClick={
              !busy &&
              managerPlanReady &&
              managerLiveAvailable !== false &&
              managerConfirmation.trim() === MANAGER_LIVE_CONFIRMATION
                ? onManagerLiveImport
                : undefined
            }
          >
            {busy ? "Importing…" : "LIVE Import"}
          </button>
          {!managerPlanReady ? (
            <p className="text-sm leading-6 text-content-muted">
              Run the dry-run again before LIVE Import.
            </p>
          ) : null}
        </div>
      ) : null}

      {simulated && onReturnToConfirmation ? (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            className={ui.btnSecondary}
            onClick={onReturnToConfirmation}
          >
            Return to confirmation
          </button>
          <p className="text-sm leading-6 text-content-muted">
            Selected rows and decisions stay in this session. Nothing is
            submitted from this result.
          </p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ModuleChip>
          <p className="font-semibold text-heading">{result.imported}</p>
          <p className="mt-1">
            {simulated
              ? managerImportEnabled
                ? "Ready to import"
                : "Would import (simulated)"
              : "Imported"}
          </p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{result.skipped}</p>
          <p className="mt-1">Skipped</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{result.failed}</p>
          <p className="mt-1">Failed</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{result.needsReview}</p>
          <p className="mt-1">Needs review</p>
        </ModuleChip>
      </div>

      <p className="text-sm leading-6 text-content-muted">
        {sanitizeImportClientMessage(result.message)}
      </p>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {onDownloadExecutionReport ? (
          <button
            type="button"
            className={ui.btnSecondary}
            onClick={onDownloadExecutionReport}
          >
            Download execution report
          </button>
        ) : null}
      </div>

      <div className={ui.tableWrap}>
        <table className={ui.table}>
          <thead className={ui.thead}>
            <tr>
              <th className={ui.th} scope="col">
                Row
              </th>
              <th className={ui.th} scope="col">
                Status
              </th>
              <th className={ui.th} scope="col">
                Detail
              </th>
            </tr>
          </thead>
          <tbody>
            {result.rowResults.map((row) => (
              <tr key={row.rowNumber} className={ui.tr}>
                <td className={ui.td}>{row.rowNumber}</td>
                <td className={ui.td}>
                  {executionStatusLabel(row.status, result.persisted)}
                </td>
                <td className={ui.td}>
                  {sanitizeImportClientMessage(row.detail ?? "") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {hideActions ? null : (
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row">
          {onBackToResolution ? (
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={onBackToResolution}
            >
              Back to manual resolution
            </button>
          ) : null}
          <button type="button" className={ui.btnSecondary} onClick={onStartOver}>
            Start over
          </button>
        </div>
        <Link href="/dashboard/members" className={ui.btnPrimary}>
          Back to members
        </Link>
      </div>
      )}
    </div>
  );
}
