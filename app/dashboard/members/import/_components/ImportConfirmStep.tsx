"use client";

import {
  ModuleAlert,
  ModuleChip,
  ModuleInset,
  ui,
} from "@/app/dashboard/_components/ModuleShell";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportPreviewSummary,
} from "@/app/dashboard/members/import/_lib/types";

type ImportConfirmStepProps = {
  selectedCount: number;
  summary: ImportPreviewSummary;
  busy?: boolean;
  onConfirm: () => void;
  onBack: () => void;
};

export function ImportConfirmStep({
  selectedCount,
  summary,
  busy = false,
  onConfirm,
  onBack,
}: ImportConfirmStepProps) {
  // Gate is a module constant (`false`). Read via Boolean so TypeScript does
  // not collapse the comparison while still blocking any client override path.
  const liveImportAvailable = Boolean(IMPORT_PRODUCTION_WRITES_ENABLED);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 4</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">Confirm dry-run</h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          Review the selection, then run a simulated dry-run. Import never starts
          automatically — you must confirm explicitly.
        </p>
      </div>

      <ModuleAlert tone="warning">
        <span className="font-semibold uppercase tracking-[0.16em]">DRY-RUN</span>
        {" — "}
        Production writes are disabled. This confirms a simulated run only. Live
        import is unavailable while writes remain gated.
      </ModuleAlert>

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
          <p className="mt-1">New candidates</p>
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
          <p className="font-semibold text-heading">{summary.wouldCreateMembers}</p>
          <p className="mt-1">Would create members</p>
        </ModuleChip>
      </div>

      <ModuleInset>
        <p className="text-sm leading-6 text-content-muted">
          Confirming runs <span className="text-heading">executeMemberImportDryRun</span>{" "}
          only. No members, parents, Auth users, or invitations are created.
          Update-existing remains unavailable in this milestone.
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
          <button
            type="button"
            className={ui.btnSecondary}
            disabled
            aria-disabled="true"
            title={
              liveImportAvailable
                ? undefined
                : "Live import unavailable while production writes are gated"
            }
          >
            Live import (unavailable)
          </button>
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={busy || selectedCount === 0}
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
  );
}
