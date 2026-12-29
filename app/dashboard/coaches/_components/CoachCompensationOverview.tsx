"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  formatAgreementRates,
  modelLabel,
} from "@/app/dashboard/coaches/_lib/coach-compensation";
import type { CompensationOverviewRow } from "@/app/dashboard/coaches/_lib/coach-compensation-actions";
import { coachCompensationMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-i18n";


function statusLabel(status: string, copy: ReturnType<typeof coachCompensationMessages>) {
  if (status === "active") return copy.active;
  if (status === "scheduled") return copy.scheduled;
  if (status === "expired") return copy.expired;
  if (status === "voided") return copy.voided;
  return copy.notConfigured;
}

export function CoachCompensationOverview({
  available,
  message,
  rows,
  page,
  pageCount,
}: {
  available: boolean;
  message: string | null;
  rows: CompensationOverviewRow[];
  page: number;
  pageCount: number;
}) {
  const staff = useCoachTerminology();
  const copy = coachCompensationMessages("en", staff.key);
  if (!available) {
    return (
      <ModuleCard title={copy.overview}>
        <p className="text-content-muted">{message}</p>
      </ModuleCard>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <ModuleCard title={copy.overview}>
        <p className="mb-4 text-sm text-content-muted">{copy.boundaryNote}</p>
        <p className="mb-4 text-sm text-content-muted">{copy.notConfiguredHint}</p>
        <p className="mb-4 flex flex-wrap gap-4 text-sm">
          <Link href="/dashboard/coaches/compensation/monthly" className={ui.link}>
            Monthly Preview
          </Link>
          <Link href="/dashboard/coaches/compensation/approval" className={ui.link}>
            Monthly Approval
          </Link>
        </p>
        {rows.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.empty}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.coach}</th>
                  <th className={ui.th}>{copy.model}</th>
                  <th className={ui.th}>{copy.rates}</th>
                  <th className={ui.th}>{copy.currency}</th>
                  <th className={ui.th}>{copy.effectiveDate}</th>
                  <th className={ui.th}>{copy.status}</th>
                  <th className={ui.th}>{copy.action}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const shown = row.current ?? row.scheduled;
                  return (
                    <tr key={row.coachId} className={ui.tr}>
                      <td className={ui.td}>{row.coachName}</td>
                      <td className={ui.td}>
                        {shown ? modelLabel(shown.model) : "—"}
                      </td>
                      <td className={ui.td}>
                        {shown ? formatAgreementRates(shown) : "—"}
                      </td>
                      <td className={ui.td}>{shown?.currency ?? "—"}</td>
                      <td className={ui.td}>{shown?.effectiveStart ?? "—"}</td>
                      <td className={ui.td}>{statusLabel(row.status, copy)}</td>
                      <td className={ui.td}>
                        <Link
                          href={`/dashboard/coaches/compensation/${row.coachId}`}
                          className={ui.link}
                        >
                          {copy.manage}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pageCount > 1 ? (
          <div className="mt-4 flex items-center gap-4 text-sm">
            {page > 1 ? (
              <Link
                href={`/dashboard/coaches/compensation?page=${page - 1}`}
                className={ui.link}
              >
                {copy.previousPage}
              </Link>
            ) : null}
            <span className="text-content-muted">
              {page} / {pageCount}
            </span>
            {page < pageCount ? (
              <Link
                href={`/dashboard/coaches/compensation?page=${page + 1}`}
                className={ui.link}
              >
                {copy.nextPage}
              </Link>
            ) : null}
          </div>
        ) : null}
      </ModuleCard>
    </div>
  );
}
