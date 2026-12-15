"use client";

import Link from "next/link";

import { ModuleAlert, ModuleChip, ui } from "@/app/dashboard/_components/ModuleShell";
import type { ImportExecutionResult } from "@/app/dashboard/members/import/_lib/types";

type ImportResultStepProps = {
  result: ImportExecutionResult;
  onStartOver: () => void;
};

export function ImportResultStep({
  result,
  onStartOver,
}: ImportResultStepProps) {
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 5</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">Dry-run result</h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          Summary of what would happen if production writes were enabled.
          Nothing was persisted.
        </p>
      </div>

      <ModuleAlert tone={result.persisted ? "danger" : "success"}>
        {result.persisted
          ? "Unexpected persisted=true — production writes must stay disabled."
          : "Dry-run complete. persisted=false. Production writes remain disabled."}
      </ModuleAlert>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ModuleChip>
          <p className="font-semibold text-heading">{result.imported}</p>
          <p className="mt-1">Would import</p>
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

      <p className="text-sm leading-6 text-content-muted">{result.message}</p>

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
                <td className={ui.td}>{row.status}</td>
                <td className={ui.td}>{row.detail ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
        <button type="button" className={ui.btnSecondary} onClick={onStartOver}>
          Start over
        </button>
        <Link href="/dashboard/members" className={ui.btnPrimary}>
          Back to members
        </Link>
      </div>
    </div>
  );
}
