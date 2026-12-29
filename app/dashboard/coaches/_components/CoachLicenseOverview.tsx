"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import type {
  CoachLicenseRow,
  CoachLicenseSummary,
} from "@/app/dashboard/coaches/_lib/coach-licenses-actions";
import { licenseStatusLabel } from "@/app/dashboard/coaches/_lib/coach-licenses";
import { coachLicenseMessages } from "@/app/dashboard/coaches/_lib/coach-licenses-i18n";


function pageHref(
  filters: {
    coachId: string;
    status: string;
    licenseType: string;
    expiresWithinDays: string;
    archived: string;
  },
  page: number
) {
  const params = new URLSearchParams();
  if (filters.coachId) params.set("coach", filters.coachId);
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.licenseType) params.set("type", filters.licenseType);
  if (filters.expiresWithinDays) params.set("expires", filters.expiresWithinDays);
  if (filters.archived && filters.archived !== "current") params.set("archived", filters.archived);
  params.set("page", String(page));
  return `/dashboard/coaches/licenses?${params.toString()}`;
}

export function CoachLicenseOverview({
  available,
  message,
  rows,
  summary,
  coaches,
  filters,
  page,
  pageCount,
}: {
  available: boolean;
  message: string | null;
  rows: CoachLicenseRow[];
  summary: CoachLicenseSummary;
  coaches: Array<{ id: string; name: string }>;
  filters: {
    coachId: string;
    status: string;
    licenseType: string;
    expiresWithinDays: string;
    archived: string;
  };
  page: number;
  pageCount: number;
}) {
  const staff = useCoachTerminology();
  const copy = coachLicenseMessages("en", staff.key);
  if (!available) {
    return (
      <ModuleCard title={copy.title}>
        <p className="text-content-muted">{message || copy.unavailable}</p>
      </ModuleCard>
    );
  }

  const cards = [
    [copy.total, summary.total],
    [copy.active, summary.active],
    [copy.expiringSoon, summary.expiringSoon],
    [copy.expired, summary.expired],
    [copy.noExpiration, summary.noExpiration],
  ] as const;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-panel bg-panel-inset px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-content-muted">{label}</p>
            <p className="mt-1 text-2xl font-semibold text-content">{value}</p>
          </div>
        ))}
      </div>

      <ModuleCard title="License overview">
        <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-5" method="get">
          <label className="text-sm text-content">
            {copy.coach}
            <select name="coach" defaultValue={filters.coachId} className={`${ui.input} mt-1`}>
              <option value="">{staff.all}</option>
              {coaches.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-content">
            {copy.status}
            <select name="status" defaultValue={filters.status} className={`${ui.input} mt-1`}>
              <option value="all">All statuses</option>
              <option value="active">{copy.active}</option>
              <option value="expiring_soon">{copy.expiringSoon}</option>
              <option value="expired">{copy.expired}</option>
              <option value="no_expiration">{copy.noExpiration}</option>
            </select>
          </label>
          <label className="text-sm text-content">
            {copy.type}
            <input name="type" defaultValue={filters.licenseType} className={`${ui.input} mt-1`} />
          </label>
          <label className="text-sm text-content">
            Expiration period
            <select
              name="expires"
              defaultValue={filters.expiresWithinDays}
              className={`${ui.input} mt-1`}
            >
              <option value="">Any period</option>
              <option value="30">Next 30 days</option>
              <option value="60">Next 60 days</option>
              <option value="90">Next 90 days</option>
            </select>
          </label>
          <label className="text-sm text-content">
            Records
            <select name="archived" defaultValue={filters.archived} className={`${ui.input} mt-1`}>
              <option value="current">{copy.current}</option>
              <option value="archived">{copy.archived}</option>
              <option value="all">{copy.all}</option>
            </select>
          </label>
          <div className="md:col-span-2 xl:col-span-5">
            <button type="submit" className={ui.btnPrimary}>
              Apply filters
            </button>
          </div>
        </form>

        {rows.length === 0 ? (
          <p className="mt-6 text-sm text-content-muted">{copy.empty}</p>
        ) : (
          <div className="mt-6 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-panel text-content-muted">
                  <th className="px-2 py-2 font-medium">{copy.coach}</th>
                  <th className="px-2 py-2 font-medium">{copy.license}</th>
                  <th className="px-2 py-2 font-medium">{copy.issuer}</th>
                  <th className="px-2 py-2 font-medium">{copy.issueDate}</th>
                  <th className="px-2 py-2 font-medium">{copy.expirationDate}</th>
                  <th className="px-2 py-2 font-medium">{copy.status}</th>
                  <th className="px-2 py-2 font-medium">{copy.daysUntil}</th>
                  <th className="px-2 py-2 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className={
                      row.status === "expiring_soon" && !row.archivedAt
                        ? "border-b border-panel bg-warning/10"
                        : "border-b border-panel"
                    }
                  >
                    <td className="px-2 py-3">{row.coachName}</td>
                    <td className="px-2 py-3">
                      {row.name}
                      {row.archivedAt ? (
                        <span className="ml-2 text-xs text-content-muted">Archived</span>
                      ) : null}
                    </td>
                    <td className="px-2 py-3">{row.issuer}</td>
                    <td className="px-2 py-3">{row.issueDate}</td>
                    <td className="px-2 py-3">{row.expirationDate || "—"}</td>
                    <td className="px-2 py-3">{licenseStatusLabel(row.status)}</td>
                    <td className="px-2 py-3">
                      {row.daysUntilExpiration === null ? "—" : row.daysUntilExpiration}
                    </td>
                    <td className="px-2 py-3">
                      <Link href={`/dashboard/coaches/licenses/${row.id}`} className={ui.link}>
                        {copy.view}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pageCount > 1 ? (
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-content-muted">
            <span>
              Page {page} of {pageCount}
            </span>
            {page > 1 ? (
              <Link href={pageHref(filters, page - 1)} className={ui.link}>
                Previous
              </Link>
            ) : null}
            {page < pageCount ? (
              <Link href={pageHref(filters, page + 1)} className={ui.link}>
                Next
              </Link>
            ) : null}
          </div>
        ) : null}
      </ModuleCard>
    </div>
  );
}
