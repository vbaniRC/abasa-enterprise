"use client";

import {
  ModuleAlert,
  ModuleChip,
  ModuleInset,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import type { ResolutionCounts } from "@/app/dashboard/members/import/_lib/manual-resolution";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportPreviewSummary,
} from "@/app/dashboard/members/import/_lib/types";

type ImportConfirmStepProps = {
  selectedCount: number;
  summary: ImportPreviewSummary;
  counts: ResolutionCounts;
  /** Admitted payload length. Zero while confirm is blocked. */
  wouldCreateMembers: number;
  confirmBlocked?: boolean;
  blockReasons?: string[];
  busy?: boolean;
  onConfirm: () => void;
  onBack: () => void;
  hideActions?: boolean;
  clubName?: string | null;
  /**
   * Server-computed auxiliary gate. The default is closed. A client cannot
   * turn the production write constant on from here.
   */
  testLiveWritesEnabled?: boolean;
  /** Club-manager import. LIVE Import is confirmed after the dry-run. */
  managerImportEnabled?: boolean;
  testLiveConfirmation?: string;
  onTestLiveConfirmationChange?: (value: string) => void;
  onTestLiveImport?: () => void;
  /** True while the close confirmation is open. Live import must not start. */
  actionsLocked?: boolean;
};

export function ImportConfirmStep({
  selectedCount,
  summary,
  counts,
  wouldCreateMembers,
  confirmBlocked = false,
  blockReasons = [],
  busy = false,
  onConfirm,
  onBack,
  hideActions = false,
  clubName = null,
  testLiveWritesEnabled = false,
  managerImportEnabled = false,
  testLiveConfirmation = "",
  onTestLiveConfirmationChange,
  onTestLiveImport,
  actionsLocked = false,
}: ImportConfirmStepProps) {
  // Production writes stay behind IMPORT_PRODUCTION_WRITES_ENABLED.
  void IMPORT_PRODUCTION_WRITES_ENABLED;
  const auxiliaryLive = testLiveWritesEnabled && !managerImportEnabled;
  const phraseAccepted = testLiveConfirmation.trim() === "CONFIRM TEST LIVE IMPORT";
  const testLiveReady =
    phraseAccepted &&
    !busy &&
    !actionsLocked &&
    !confirmBlocked &&
    selectedCount > 0;
  const liveDisabledReason = managerImportEnabled
    ? "LIVE Import is confirmed after this dry-run succeeds. Nothing is submitted automatically."
    : !testLiveWritesEnabled
    ? "TEST-ONLY live import is unavailable for this environment. The confirmation field stays hidden until this server authorises the auxiliary deployment. This button does not call the import RPC."
    : confirmBlocked || selectedCount === 0
      ? "Live import stays off until admitted members are ready. This button does not call the import RPC."
      : !phraseAccepted
        ? "The button stays off until you type CONFIRM TEST LIVE IMPORT exactly. Nothing is submitted automatically."
        : null;
  const confirmationField = auxiliaryLive ? (
    <label className="block w-full text-sm text-content">
      <span className="font-semibold text-heading">TEST-ONLY LIVE IMPORT</span>
      <span className="mt-1 block text-content-muted">
        Type CONFIRM TEST LIVE IMPORT to confirm this one submission. The
        database write gate is checked by the server after submission. This
        field does not open it.
      </span>
      <input
        className={`${ui.input} mt-2`}
        value={testLiveConfirmation}
        onChange={(event) =>
          onTestLiveConfirmationChange?.(event.target.value)
        }
        autoComplete="off"
        aria-label="Type CONFIRM TEST LIVE IMPORT"
        placeholder="CONFIRM TEST LIVE IMPORT"
      />
    </label>
  ) : null;
  const liveButton = managerImportEnabled ? null : (
    <button
      type="button"
      className={ui.btnSecondary}
      disabled={!auxiliaryLive || !testLiveReady}
      aria-disabled={!auxiliaryLive || !testLiveReady}
      title={
        auxiliaryLive
          ? "Submit this TEST-ONLY import once"
          : "TEST-ONLY live import is unavailable"
      }
      onClick={auxiliaryLive && testLiveReady ? onTestLiveImport : undefined}
    >
      {auxiliaryLive
        ? busy
          ? "Importing…"
          : "TEST-ONLY LIVE IMPORT"
        : "Live import (unavailable)"}
    </button>
  );

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 5</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">
          Confirm dry-run
        </h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          {testLiveWritesEnabled
            ? "Review the selection, then run a simulated dry-run. TEST-ONLY LIVE IMPORT is a separate button and does not run from this confirmation."
            : "Review the selection, then run a simulated dry-run. Import never starts automatically — you must confirm explicitly."}
        </p>
      </div>

      <ModuleInset>
        <p className="text-sm leading-6 text-content">
          Target club:{" "}
          <span className="font-semibold text-heading">
            {clubName?.trim() || "Club name is not available for this session."}
          </span>
        </p>
        <p className="mt-2 text-sm leading-6 text-content-muted">
          Members to import: {counts.finalMemberCandidateCount}. Members skipped:{" "}
          {counts.excludedDuplicateRows + counts.excludedNonMemberRows}. Members
          requiring attention: {counts.needsManualReview + counts.invalid}.
        </p>
        <p className="mt-2 text-sm leading-6 text-content-muted">
          {managerImportEnabled
            ? "This dry-run does not save members. LIVE Import is confirmed on the next step."
            : testLiveWritesEnabled
            ? "The confirmation field is beside the TEST-ONLY LIVE IMPORT button. A repeated submission uses the same import run."
            : "TEST-ONLY live import is unavailable for this environment. This control does not call the import RPC."}
        </p>
      </ModuleInset>

      {managerImportEnabled ? (
        <ModuleAlert tone="warning">
          <span className="font-semibold uppercase tracking-[0.16em]">DRY-RUN</span>
          {" — "}
          This confirms the reviewed plan. LIVE Import does not start from this
          step.
        </ModuleAlert>
      ) : testLiveWritesEnabled ? (
        <ModuleAlert tone="warning">
          TEST-ONLY LIVE IMPORT sends the admitted rows to the existing auxiliary
          action. It still requires the server checks and does not start
          automatically.
        </ModuleAlert>
      ) : (
        <ModuleAlert tone="warning">
          <span className="font-semibold uppercase tracking-[0.16em]">DRY-RUN</span>
          {" — "}
          Production writes are disabled. This confirms a simulated run only. The
          TEST-ONLY button stays off until this server authorises the auxiliary
          deployment.
        </ModuleAlert>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <ModuleChip>
          <p className="font-semibold text-heading">{counts.includedNewCandidates}</p>
          <p className="mt-1">Included New candidates</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">
            {counts.includedResolvedDuplicateKeepers}
          </p>
          <p className="mt-1">Included resolved duplicate keepers</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{counts.excludedDuplicateRows}</p>
          <p className="mt-1">Excluded duplicate rows</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{counts.excludedNonMemberRows}</p>
          <p className="mt-1">Excluded coach/staff/non-member rows</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{counts.needsManualReview}</p>
          <p className="mt-1">Needs manual review</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{counts.invalid}</p>
          <p className="mt-1">Invalid</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">
            {counts.finalMemberCandidateCount}
          </p>
          <p className="mt-1">Final member candidate count</p>
        </ModuleChip>
      </div>

      {confirmBlocked ? (
        <ModuleAlert tone="warning">
          <p className="font-semibold">Confirm is blocked</p>
          <ul className="mt-2 list-disc pl-5">
            {blockReasons.slice(0, 8).map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </ModuleAlert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.totalRows}</p>
          <p className="mt-1">Total rows</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{selectedCount}</p>
          <p className="mt-1">Selected</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.newCandidates}</p>
          <p className="mt-1">Pre-resolution New candidates</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.exactMatches}</p>
          <p className="mt-1">Exact matches</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.possibleDuplicates}</p>
          <p className="mt-1">Possible duplicates</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.invalidRows}</p>
          <p className="mt-1">Invalid</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.parentReviewRows}</p>
          <p className="mt-1">Parent review</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{wouldCreateMembers}</p>
          <p className="mt-1">Would create members</p>
        </ModuleChip>
      </div>

      <ModuleInset>
        <p className="text-sm leading-6 text-content-muted">
          Would create members is the admitted member payload: pre-resolution
          New candidates that stay included, plus resolved duplicate keepers.
          Excluded non-members and losing duplicate rows are not in that count.{" "}
          {managerImportEnabled
            ? "Confirming runs the dry-run only. LIVE Import is a separate confirmation after the dry-run. Existing members are not updated."
            : testLiveWritesEnabled
            ? "Confirming runs the dry-run only. TEST-ONLY LIVE IMPORT is the separate button and does not start from this confirmation. Update-existing remains unavailable."
            : "Confirming runs executeMemberImportDryRun only. No members, parents, Auth users, or invitations are created. Update-existing remains unavailable in this milestone."}
        </p>
        {summary.parentReviewRows > 0 ? (
          <p className="mt-3 text-sm leading-6 text-content-muted">
            <span className="font-semibold text-heading">
              {summary.parentReviewRows} Parent review
            </span>{" "}
            row{summary.parentReviewRows === 1 ? "" : "s"} may be included —
            selection imports the <span className="font-semibold">member only</span>.
            Parent names stay review-only (no parents / members_parents writes,
            willCreateAuthUser=false).
          </p>
        ) : null}
      </ModuleInset>

      {hideActions ? (
        <div className="flex flex-col items-start gap-3">
          {confirmationField}
          {liveDisabledReason ? (
            <p className="text-sm leading-6 text-content-muted">{liveDisabledReason}</p>
          ) : null}
          {liveButton}
        </div>
      ) : (
      <div className="flex flex-col gap-3">
        {confirmationField}
        {liveDisabledReason ? (
          <p className="text-sm leading-6 text-content-muted">{liveDisabledReason}</p>
        ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center">
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={onBack}
          disabled={busy}
        >
          Back
        </button>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {liveButton}
          <p className="text-sm leading-6 text-content-muted">
            {testLiveWritesEnabled
              ? "One submission. A retry keeps the same import run."
              : "This control does not call the import RPC."}
          </p>
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={busy || confirmBlocked || selectedCount === 0}
            onClick={onConfirm}
            aria-label={`Run dry-run simulation for ${selectedCount} selected members`}
          >
            {busy
              ? "Running dry-run…"
              : `Run dry-run simulation (${selectedCount})`}
          </button>
        </div>
      </div>
      </div>
      )}
    </div>
  );
}
