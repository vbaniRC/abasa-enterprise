"use client";

import { ModuleAlert, ModuleChip, ModuleInset, ui } from "@/app/dashboard/_components/ModuleShell";
import type { ImportPreviewSummary } from "@/app/dashboard/members/import/_lib/types";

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
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 4</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">Confirm import</h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          Review the selection, then run a dry-run. Import never starts
          automatically — you must confirm explicitly.
        </p>
      </div>

      <ModuleAlert tone="warning">
        Production writes are disabled for Import 1.0 development. Dry-run only.
      </ModuleAlert>

      <div className="grid gap-3 sm:grid-cols-3">
        <ModuleChip>
          <p className="font-semibold text-heading">{selectedCount}</p>
          <p className="mt-1">Selected members</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.totalRows}</p>
          <p className="mt-1">Rows in file</p>
        </ModuleChip>
        <ModuleChip>
          <p className="font-semibold text-heading">{summary.possibleDuplicates}</p>
          <p className="mt-1">Possible duplicates</p>
        </ModuleChip>
      </div>

      <ModuleInset>
        <p className="text-sm leading-6 text-content-muted">
          Confirming runs <span className="text-heading">executeMemberImportDryRun</span>{" "}
          only. No members, parents, Auth users, or invitations are created.
          Update-existing remains unavailable in this milestone.
        </p>
      </ModuleInset>

      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={onBack}
          disabled={busy}
        >
          Back
        </button>
        <button
          type="button"
          className={ui.btnPrimary}
          disabled={busy || selectedCount === 0}
          onClick={onConfirm}
          aria-label={`Import selected members (${selectedCount})`}
        >
          {busy
            ? "Running dry-run…"
            : `Import selected members (${selectedCount})`}
        </button>
      </div>
    </div>
  );
}
