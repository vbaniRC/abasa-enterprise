"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  formatWorkInstant,
  localTimeFromInstant,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";
import type { MonthlyWorkHoursWorkspace } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly-actions";
import {
  formatMonthlyDecimalHours,
  formatMonthlyHours,
  monthlyWorkHoursHref,
  reportingDate,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";
import { coachWorkHoursMonthlyMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly-i18n";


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
  statusCopy: ReturnType<typeof coachWorkHoursMessages>
) {
  if (status === "approved") return statusCopy.approved;
  if (status === "submitted") return statusCopy.submitted;
  if (status === "rejected") return statusCopy.rejected;
  return status;
}

function HoursFigure({
  label,
  minutes,
}: {
  label: string;
  minutes: number;
}) {
  return (
    <div className="rounded-2xl border border-panel bg-panel-inset px-4 py-4">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold text-heading">
        {formatMonthlyHours(minutes)}
      </p>
      <p className="mt-1 text-sm text-content-muted">
        {formatMonthlyDecimalHours(minutes)} h · {minutes} min
      </p>
    </div>
  );
}

export function CoachMonthlyWorkHoursOverview({
  workspace,
}: {
  workspace: MonthlyWorkHoursWorkspace;
}) {
  const staff = useCoachTerminology();
  const copy = coachWorkHoursMonthlyMessages("en", staff.key);
  const statusCopy = coachWorkHoursMessages("en", staff.key);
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
              <option value="approved">{statusCopy.approved}</option>
              <option value="submitted">{statusCopy.submitted}</option>
              <option value="rejected">{statusCopy.rejected}</option>
            </select>
          </label>
          <div className="md:col-span-4">
            <button type="submit" className={ui.btnPrimary}>
              {copy.applyFilters}
            </button>
          </div>
        </form>
        <p className="mt-4 text-sm text-content-muted">{copy.reportingNote}</p>
        <p className="mt-1 text-sm text-content-muted">
          Club timezone: {timeZone}
        </p>
      </ModuleCard>

      <ModuleCard title="Monthly summary">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <HoursFigure
            label={copy.approvedHours}
            minutes={overview.summary.approvedMinutes}
          />
          <HoursFigure
            label={copy.submittedHours}
            minutes={overview.summary.submittedMinutes}
          />
          <HoursFigure
            label={copy.rejectedHours}
            minutes={overview.summary.rejectedMinutes}
          />
          <HoursFigure
            label={copy.recordedHours}
            minutes={overview.summary.recordedMinutes}
          />
        </div>
        <p className="mt-4 text-sm text-content-muted">
          {copy.coachesRepresented}: {overview.summary.coachCount}
        </p>
        <p className="mt-2 text-sm text-content-muted">{copy.approvedNotPayable}</p>
        <p className="mt-1 text-sm text-content-muted">{copy.minutesCanonical}</p>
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
                  <th className={ui.th}>{copy.approvedHours}</th>
                  <th className={ui.th}>{copy.submittedHours}</th>
                  <th className={ui.th}>{copy.rejectedHours}</th>
                  <th className={ui.th}>{copy.recordedHours}</th>
                  <th className={ui.th}>Records</th>
                  <th className={ui.th}>{copy.details}</th>
                </tr>
              </thead>
              <tbody>
                {overview.coaches.map((coach) => (
                  <tr key={coach.coachId} className={ui.tr}>
                    <td className={ui.td}>{coach.coachName}</td>
                    <td className={ui.td}>
                      {formatMonthlyHours(coach.approvedMinutes)}
                    </td>
                    <td className={ui.td}>
                      {formatMonthlyHours(coach.submittedMinutes)}
                    </td>
                    <td className={ui.td}>
                      {formatMonthlyHours(coach.rejectedMinutes)}
                    </td>
                    <td className={ui.td}>
                      {formatMonthlyHours(coach.recordedMinutes)}
                    </td>
                    <td className={ui.td}>{coach.recordCount}</td>
                    <td className={ui.td}>
                      <Link
                        href={monthlyWorkHoursHref({
                          ...filters,
                          coachId: coach.coachId,
                          page: 1,
                        })}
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
      </ModuleCard>

      <ModuleCard title={copy.details}>
        {overview.details.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.empty}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.coach}</th>
                  <th className={ui.th}>{copy.trainingSession}</th>
                  <th className={ui.th}>{copy.group}</th>
                  <th className={ui.th}>{copy.trainingDate}</th>
                  <th className={ui.th}>{copy.startTime}</th>
                  <th className={ui.th}>{copy.endTime}</th>
                  <th className={ui.th}>{copy.duration}</th>
                  <th className={ui.th}>{copy.status}</th>
                  <th className={ui.th}>{copy.review}</th>
                </tr>
              </thead>
              <tbody>
                {overview.details.map((record) => (
                  <tr key={record.id} className={ui.tr}>
                    <td className={ui.td}>{record.coachName}</td>
                    <td className={ui.td}>{record.sessionLabel ?? "—"}</td>
                    <td className={ui.td}>{record.groupName ?? "—"}</td>
                    <td className={ui.td}>{reportingDate(record)}</td>
                    <td className={ui.td}>
                      {localTimeFromInstant(record.startedAt, timeZone) || "—"}
                    </td>
                    <td className={ui.td}>
                      {record.endedAt
                        ? localTimeFromInstant(record.endedAt, timeZone)
                        : "—"}
                    </td>
                    <td className={ui.td}>
                      {record.durationMinutes === null
                        ? "—"
                        : formatMonthlyHours(record.durationMinutes)}
                    </td>
                    <td className={ui.td}>
                      {statusLabel(record.status, statusCopy)}
                      {record.rejectionReason ? (
                        <span className="mt-1 block text-xs text-content-muted">
                          {record.rejectionReason}
                        </span>
                      ) : null}
                      {record.approvedAt ? (
                        <span className="mt-1 block text-xs text-content-muted">
                          {formatWorkInstant(record.approvedAt, timeZone)}
                        </span>
                      ) : null}
                    </td>
                    <td className={ui.td}>
                      <Link href="/dashboard/coaches/work-hours" className={ui.link}>
                        {copy.openReview}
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
                href={monthlyWorkHoursHref({ ...filters, page: filters.page - 1 })}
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
                href={monthlyWorkHoursHref({ ...filters, page: filters.page + 1 })}
                className={ui.link}
              >
                {copy.nextPage}
              </Link>
            ) : null}
          </div>
        ) : null}
        <p className="mt-4 text-sm">
          <Link href="/dashboard/coaches/work-hours" className={ui.link}>
            {copy.reviewLink}
          </Link>
        </p>
      </ModuleCard>
    </div>
  );
}
