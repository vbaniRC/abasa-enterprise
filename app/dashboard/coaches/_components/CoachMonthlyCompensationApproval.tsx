"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import { formatMinorAmount, modelLabel } from "@/app/dashboard/coaches/_lib/coach-compensation";
import {
  compensationApprovalDetailHref,
  compensationApprovalHref,
} from "@/app/dashboard/coaches/_lib/coach-compensation-approval";
import {
  generateCompensationDraftAction,
  type CompensationApprovalWorkspace,
} from "@/app/dashboard/coaches/_lib/coach-compensation-approval-actions";
import { coachCompensationApprovalMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-approval-i18n";


const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function statusLabel(
  status: string,
  copy: ReturnType<typeof coachCompensationApprovalMessages>
) {
  if (status === "draft") return copy.draft;
  if (status === "approved") return copy.approved;
  if (status === "rejected") return copy.rejected;
  if (status === "superseded") return copy.superseded;
  return copy.none;
}

function amountLabel(minor: number | null, currency: string | null) {
  if (minor === null || !currency) return "—";
  return formatMinorAmount(minor, currency);
}

export function CoachMonthlyCompensationApproval({
  workspace,
}: {
  workspace: CompensationApprovalWorkspace;
}) {
  const staff = useCoachTerminology();
  const copy = coachCompensationApprovalMessages("en", staff.key);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  if (!workspace.available) {
    return (
      <ModuleCard title={copy.title}>
        <p className="text-content-muted">{workspace.message}</p>
      </ModuleCard>
    );
  }

  const { filters, summary } = workspace;
  const years = [filters.year - 1, filters.year, filters.year + 1];

  function generate(coachId: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await generateCompensationDraftAction({
        coachId,
        year: filters.year,
        month: filters.month,
      });
      setMessage(result.message);
      if (result.ok && result.recordId) {
        router.push(compensationApprovalDetailHref(result.recordId, filters));
        router.refresh();
      } else {
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <ModuleCard title="Filters">
        <p className="mb-4 flex flex-wrap gap-4 text-sm">
          <Link href="/dashboard/coaches/compensation" className={ui.link}>
            {copy.configurationLink}
          </Link>
          <Link href="/dashboard/coaches/compensation/monthly" className={ui.link}>
            {copy.previewLink}
          </Link>
        </p>
        <p className="mb-4 text-sm text-content-muted">{copy.boundaryNote}</p>
        <form method="get" className="grid gap-4 md:grid-cols-4">
          <label className={ui.label}>
            {copy.month}
            <select name="month" defaultValue={String(filters.month)} className={ui.input}>
              {MONTHS.map((label, index) => (
                <option key={label} value={index + 1}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            {copy.year}
            <select name="year" defaultValue={String(filters.year)} className={ui.input}>
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            {copy.coach}
            <select name="coach" defaultValue={filters.coachId ?? ""} className={ui.input}>
              <option value="">{copy.allCoaches}</option>
              {workspace.coaches.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.name}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            {copy.status}
            <select name="status" defaultValue={filters.status} className={ui.input}>
              <option value="all">{copy.allStatuses}</option>
              <option value="none">{copy.none}</option>
              <option value="draft">{copy.draft}</option>
              <option value="approved">{copy.approved}</option>
              <option value="rejected">{copy.rejected}</option>
              <option value="superseded">{copy.superseded}</option>
            </select>
          </label>
          <div className="md:col-span-4">
            <button type="submit" className={ui.btnPrimary}>
              {copy.applyFilters}
            </button>
          </div>
        </form>
      </ModuleCard>

      <ModuleCard title={copy.summary}>
        <dl className="grid gap-3 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-content-muted">{copy.coachCount}</dt>
            <dd className="text-lg font-semibold">{summary.coachCount}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">{copy.draftCount}</dt>
            <dd className="text-lg font-semibold">{summary.draftCount}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">{copy.approvedCount}</dt>
            <dd className="text-lg font-semibold">{summary.approvedCount}</dd>
          </div>
        </dl>
        <p className="mt-4 text-sm text-content-muted">{copy.draftTotals}</p>
        <p className="text-sm">
          {summary.draftTotalsByCurrency.length === 0
            ? "—"
            : summary.draftTotalsByCurrency
                .map((item) => formatMinorAmount(item.totalMinor, item.currency))
                .join(" · ")}
        </p>
        <p className="mt-3 text-sm text-content-muted">{copy.approvedTotals}</p>
        <p className="text-sm">
          {summary.approvedTotalsByCurrency.length === 0
            ? "—"
            : summary.approvedTotalsByCurrency
                .map((item) => formatMinorAmount(item.totalMinor, item.currency))
                .join(" · ")}
        </p>
      </ModuleCard>

      <ModuleCard title={copy.title}>
        {message ? <p className="mb-4 text-sm text-content-muted">{message}</p> : null}
        {workspace.message ? <p className="mb-4 text-sm text-content-muted">{workspace.message}</p> : null}
        <div className={ui.tableWrap}>
          <table className={ui.table}>
            <thead className={ui.thead}>
              <tr>
                <th className={ui.th}>{copy.coach}</th>
                <th className={ui.th}>{copy.model}</th>
                <th className={ui.th}>{copy.currency}</th>
                <th className={ui.th}>{copy.draftAmount}</th>
                <th className={ui.th}>{copy.approvedAmount}</th>
                <th className={ui.th}>{copy.status}</th>
                <th className={ui.th}>{copy.lastAction}</th>
                <th className={ui.th}>{copy.action}</th>
              </tr>
            </thead>
            <tbody>
              {workspace.rows.map((row) => (
                <tr key={row.coachId} className={ui.tr}>
                  <td className={ui.td}>{row.coachName}</td>
                  <td className={ui.td}>{row.model ? modelLabel(row.model) : "—"}</td>
                  <td className={ui.td}>
                    {row.draftCurrency && row.approvedCurrency && row.draftCurrency !== row.approvedCurrency
                      ? `${row.draftCurrency} / ${row.approvedCurrency}`
                      : (row.draftCurrency ?? row.approvedCurrency ?? row.currency ?? "—")}
                  </td>
                  <td className={ui.td}>{amountLabel(row.draftMinor, row.draftCurrency)}</td>
                  <td className={ui.td}>{amountLabel(row.approvedMinor, row.approvedCurrency)}</td>
                  <td className={ui.td}>{statusLabel(row.status, copy)}</td>
                  <td className={ui.td}>{row.lastAction ?? "—"}</td>
                  <td className={ui.td}>
                    <div className="flex flex-wrap gap-3">
                      {row.status === "none" || row.status === "rejected" || row.status === "superseded" ? (
                        <button
                          type="button"
                          className={ui.link}
                          disabled={pending}
                          onClick={() => generate(row.coachId)}
                        >
                          {copy.generateDraft}
                        </button>
                      ) : null}
                      {row.recordId ? (
                        <Link
                          href={compensationApprovalDetailHref(row.recordId, filters)}
                          className={ui.link}
                        >
                          {row.status === "draft" ? copy.review : copy.viewHistory}
                        </Link>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex gap-4 text-sm">
          {filters.page > 1 ? (
            <Link
              href={compensationApprovalHref({ ...filters, page: filters.page - 1 })}
              className={ui.link}
            >
              Previous
            </Link>
          ) : null}
          {filters.page < workspace.pageCount ? (
            <Link
              href={compensationApprovalHref({ ...filters, page: filters.page + 1 })}
              className={ui.link}
            >
              Next
            </Link>
          ) : null}
        </div>
      </ModuleCard>
    </div>
  );
}
