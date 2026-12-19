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
}: ImportConfirmStepProps) {
  // Gate is a module constant (`false`). Read via Boolean so TypeScript does
  // not collapse the comparison while still blocking any client override path.
  const liveImportAvailable = Boolean(IMPORT_PRODUCTION_WRITES_ENABLED);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 5</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">Confirm dry-run</h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          Review the selection, then run a simulated dry-run. Import never starts
          automatically — you must confirm explicitly.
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
          Live import stays off until the owner approves the write gate. This
          control does not call the import RPC.
        </p>
      </ModuleInset>

      <ModuleAlert tone="warning">
        <span className="font-semibold uppercase tracking-[0.16em]">DRY-RUN</span>
        {" — "}
        Production writes are disabled. This confirms a simulated run only. Live
        import is unavailable while writes remain gated.
      </ModuleAlert>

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
          Excluded non-members and losing duplicate rows are not in that count.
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

      {hideActions ? (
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
      ) : (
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
          <p className="text-sm leading-6 text-content-muted">
            Live import stays off until the owner approves the write gate. This
            control does not call the import RPC.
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
      )}
    </div>
  );
}
