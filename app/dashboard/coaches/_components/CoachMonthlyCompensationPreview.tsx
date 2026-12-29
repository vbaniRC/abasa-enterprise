"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import { formatMinorAmount } from "@/app/dashboard/coaches/_lib/coach-compensation";
import type { CompensationPreviewWorkspace } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-actions";
import {
  compensationPreviewDetailHref,
  compensationPreviewHref,
  previewStatusLabel,
  type CompensationPreviewStatus,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";
import { coachCompensationPreviewMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-i18n";
import { formatMonthlyHours } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";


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

function statusLabel(status: CompensationPreviewStatus, copy: ReturnType<typeof coachCompensationPreviewMessages>) {
  if (status === "calculated") return copy.calculated;
  if (status === "no_agreement") return copy.noAgreement;
  if (status === "no_eligible_approved_work") return copy.noEligibleApprovedWork;
  if (status === "missing_agreement_coverage") return copy.missingAgreementCoverage;
  if (status === "configuration_conflict") return copy.configurationConflict;
  return copy.reviewRequired;
}

function amountLabel(minor: number | null, currency: string | null, copy: { noAmount: string }) {
  if (minor === null || !currency) {
    return copy.noAmount;
  }
  return formatMinorAmount(minor, currency);
}

export function CoachMonthlyCompensationPreview({
  workspace,
}: {
  workspace: CompensationPreviewWorkspace;
}) {
  const staff = useCoachTerminology();
  const copy = coachCompensationPreviewMessages("en", staff.key);
  if (!workspace.available) {
    return (
      <ModuleCard title={copy.title}>
        <p className="text-content-muted">{workspace.message}</p>
      </ModuleCard>
    );
  }

  const { overview, timeZone } = workspace;
  const filters = overview.filters;
  const years = [filters.year - 1, filters.year, filters.year + 1];

  return (
    <div className="flex flex-col gap-6">
      <ModuleCard title="Filters">
        <p className="mb-4 text-sm">
          <Link href="/dashboard/coaches/compensation" className={ui.link}>
            {copy.configurationLink}
          </Link>
        </p>
        <form method="get" className="grid gap-4 md:grid-cols-4">
          <label className={ui.label}>
            {copy.month}
            <select
              name="month"
              defaultValue={String(filters.month)}
              className={ui.input}
            >
              {MONTHS.map((label, index) => (
                <option key={label} value={String(index + 1)}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            {copy.year}
            <select
              name="year"
              defaultValue={String(filters.year)}
              className={ui.input}
            >
              {years.map((year) => (
                <option key={year} value={String(year)}>
                  {year}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            {copy.coach}
            <select
              name="coach"
              defaultValue={filters.coachId ?? "all"}
              className={ui.input}
            >
              <option value="all">{copy.allCoaches}</option>
              {workspace.coaches.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.name}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            {copy.status}
            <select
              name="status"
              defaultValue={filters.status}
              className={ui.input}
            >
              <option value="all">{copy.allStatuses}</option>
              <option value="calculated">{copy.calculated}</option>
              <option value="no_agreement">{copy.noAgreement}</option>
              <option value="no_eligible_approved_work">
                {copy.noEligibleApprovedWork}
              </option>
              <option value="missing_agreement_coverage">
                {copy.missingAgreementCoverage}
              </option>
              <option value="configuration_conflict">
                {copy.configurationConflict}
              </option>
              <option value="review_required">{copy.reviewRequired}</option>
            </select>
          </label>
          <div className="md:col-span-4">
            <button type="submit" className={ui.btnPrimary}>
              {copy.applyFilters}
            </button>
          </div>
        </form>
        <p className="mt-4 text-sm text-content-muted">{copy.previewNote}</p>
        <p className="mt-1 text-sm text-content-muted">{copy.prorationNote}</p>
        <p className="mt-1 text-sm text-content-muted">{copy.roundingNote}</p>
        <p className="mt-1 text-sm text-content-muted">{copy.additiveNote}</p>
        <p className="mt-1 text-sm text-content-muted">
          {copy.timezone}: {timeZone}
        </p>
      </ModuleCard>

      <ModuleCard title={copy.summary}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <SummaryFigure label={copy.coachCount} value={String(overview.summary.coachCount)} />
          <SummaryFigure
            label={copy.calculatedCount}
            value={String(overview.summary.calculatedCount)}
          />
          <SummaryFigure
            label={copy.reviewCount}
            value={String(overview.summary.reviewCount)}
          />
          <SummaryFigure
            label={copy.approvedHours}
            value={formatMonthlyHours(overview.summary.approvedMinutes)}
          />
          <SummaryFigure
            label={copy.eligibleSessions}
            value={String(overview.summary.eligibleSessionCount)}
          />
          <div className="rounded-2xl border border-panel bg-panel-inset px-4 py-4">
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-content-subtle">
              {copy.totalsByCurrency}
            </p>
            {overview.summary.totalsByCurrency.length === 0 ? (
              <p className="mt-2 text-2xl font-semibold text-heading">{copy.noAmount}</p>
            ) : (
              overview.summary.totalsByCurrency.map((total) => (
                <p key={total.currency} className="mt-2 text-2xl font-semibold text-heading">
                  {formatMinorAmount(total.totalMinor, total.currency)}
                </p>
              ))
            )}
          </div>
        </div>
      </ModuleCard>

      <ModuleCard title={copy.coachOverview}>
        {overview.coaches.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.empty}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.coach}</th>
                  <th className={ui.th}>{copy.model}</th>
                  <th className={ui.th}>{copy.currency}</th>
                  <th className={ui.th}>{copy.fixedComponent}</th>
                  <th className={ui.th}>{copy.hourlyComponent}</th>
                  <th className={ui.th}>{copy.perTrainingComponent}</th>
                  <th className={ui.th}>{copy.totalPreview}</th>
                  <th className={ui.th}>{copy.status}</th>
                  <th className={ui.th}>{copy.viewDetails}</th>
                </tr>
              </thead>
              <tbody>
                {overview.coaches.map((coach) => (
                  <tr key={coach.coachId} className={ui.tr}>
                    <td className={ui.td}>{coach.coachName}</td>
                    <td className={ui.td}>{coach.modelLabel}</td>
                    <td className={ui.td}>{coach.currency ?? copy.noAmount}</td>
                    <td className={ui.td}>{amountLabel(coach.fixedMinor, coach.currency, copy)}</td>
                    <td className={ui.td}>{amountLabel(coach.hourlyMinor, coach.currency, copy)}</td>
                    <td className={ui.td}>
                      {amountLabel(coach.perTrainingMinor, coach.currency, copy)}
                    </td>
                    <td className={ui.td}>{amountLabel(coach.totalMinor, coach.currency, copy)}</td>
                    <td className={ui.td}>{statusLabel(coach.status, copy)}</td>
                    <td className={ui.td}>
                      <Link
                        href={compensationPreviewDetailHref(coach.coachId, filters)}
                        className={ui.link}
                      >
                        {copy.viewDetails}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {overview.pageCount > 1 ? (
          <div className="mt-4 flex items-center gap-4 text-sm">
            {filters.page > 1 ? (
              <Link
                href={compensationPreviewHref({ ...filters, page: filters.page - 1 })}
                className={ui.link}
              >
                {copy.previousPage}
              </Link>
            ) : null}
            <span className="text-content-muted">
              {filters.page} / {overview.pageCount}
            </span>
            {filters.page < overview.pageCount ? (
              <Link
                href={compensationPreviewHref({ ...filters, page: filters.page + 1 })}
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

function SummaryFigure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-panel bg-panel-inset px-4 py-4">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold text-heading">{value}</p>
    </div>
  );
}

export { previewStatusLabel };
