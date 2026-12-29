"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import Link from "next/link";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  formatAgreementRates,
  formatMinorAmount,
} from "@/app/dashboard/coaches/_lib/coach-compensation";
import type { CompensationPreviewDetailWorkspace } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-actions";
import {
  compensationPreviewDetailHref,
  type CompensationPreviewFilters,
  type CompensationPreviewStatus,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";
import { coachCompensationPreviewMessages } from "@/app/dashboard/coaches/_lib/coach-compensation-preview-i18n";
import { formatMonthlyHours } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";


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

export function CoachMonthlyCompensationDetail({
  workspace,
  overviewFilters,
}: {
  workspace: CompensationPreviewDetailWorkspace;
  overviewFilters: CompensationPreviewFilters;
}) {
  const staff = useCoachTerminology();
  const copy = coachCompensationPreviewMessages("en", staff.key);
  if (!workspace.available || !workspace.detail) {
    return (
      <ModuleCard title={copy.details}>
        <p className="text-content-muted">{workspace.message}</p>
      </ModuleCard>
    );
  }

  const { preview, filters } = workspace.detail;
  const monthLabel = `${filters.year}-${String(filters.month).padStart(2, "0")}`;

  return (
    <div className="flex flex-col gap-6">
      <ModuleCard title={workspace.coachName ?? preview.coachName}>
        <p className="text-sm text-content-muted">{copy.previewNote}</p>
        <p className="mt-2 text-sm text-content-muted">
          {copy.selectedMonth}: {monthLabel}
        </p>
        <p className="mt-1 text-sm text-content-muted">
          {copy.timezone}: {workspace.timeZone}
        </p>
        <p className="mt-1 text-sm text-content-muted">
          {copy.status}: {statusLabel(preview.status, copy)}
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <AmountFigure
            label={copy.fixedComponent}
            value={amountLabel(preview.fixedMinor, preview.currency, copy)}
          />
          <AmountFigure
            label={copy.hourlyComponent}
            value={amountLabel(preview.hourlyMinor, preview.currency, copy)}
          />
          <AmountFigure
            label={copy.perTrainingComponent}
            value={amountLabel(preview.perTrainingMinor, preview.currency, copy)}
          />
          <AmountFigure
            label={copy.totalPreview}
            value={amountLabel(preview.totalMinor, preview.currency, copy)}
          />
        </div>
        <p className="mt-4 text-sm text-content-muted">
          {copy.approvedMinutes}: {preview.approvedMinutes} · {copy.eligibleSessions}:{" "}
          {preview.eligibleSessionCount}
        </p>
      </ModuleCard>

      <ModuleCard title={copy.agreements}>
        {preview.agreements.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.noAgreement}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.model}</th>
                  <th className={ui.th}>{copy.effectiveDates}</th>
                  <th className={ui.th}>{copy.ratesUsed}</th>
                  <th className={ui.th}>{copy.currency}</th>
                </tr>
              </thead>
              <tbody>
                {preview.agreements.map((agreement) => (
                  <tr key={agreement.id} className={ui.tr}>
                    <td className={ui.td}>{agreement.model}</td>
                    <td className={ui.td}>
                      {agreement.effectiveStart} – {agreement.effectiveEnd ?? "open"}
                    </td>
                    <td className={ui.td}>{formatAgreementRates(agreement)}</td>
                    <td className={ui.td}>{agreement.currency}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModuleCard>

      <ModuleCard title={copy.proration}>
        <p className="mb-4 text-sm text-content-muted">{copy.prorationNote}</p>
        {preview.fixedSegments.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.noAmount}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.effectiveDates}</th>
                  <th className={ui.th}>{copy.coveredDays}</th>
                  <th className={ui.th}>{copy.daysInMonth}</th>
                  <th className={ui.th}>{copy.unrounded}</th>
                  <th className={ui.th}>{copy.fixedComponent}</th>
                </tr>
              </thead>
              <tbody>
                {preview.fixedSegments.map((segment) => (
                  <tr key={`${segment.agreementId}-${segment.segmentStart}`} className={ui.tr}>
                    <td className={ui.td}>
                      {segment.segmentStart} – {segment.segmentEnd}
                    </td>
                    <td className={ui.td}>{segment.coveredDays}</td>
                    <td className={ui.td}>{segment.daysInMonth}</td>
                    <td className={ui.td}>{segment.unroundedNumerator}</td>
                    <td className={ui.td}>
                      {formatMinorAmount(segment.amountMinor, segment.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModuleCard>

      <ModuleCard title={copy.hourlyComponent}>
        <p className="mb-4 text-sm text-content-muted">{copy.roundingNote}</p>
        {preview.hourlySegments.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.noAmount}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.ratesUsed}</th>
                  <th className={ui.th}>{copy.approvedMinutes}</th>
                  <th className={ui.th}>{copy.unrounded}</th>
                  <th className={ui.th}>{copy.hourlyComponent}</th>
                </tr>
              </thead>
              <tbody>
                {preview.hourlySegments.map((segment) => (
                  <tr
                    key={`${segment.agreementId}-${segment.rateMinor}`}
                    className={ui.tr}
                  >
                    <td className={ui.td}>
                      {formatMinorAmount(segment.rateMinor, segment.currency)}
                    </td>
                    <td className={ui.td}>{segment.approvedMinutes}</td>
                    <td className={ui.td}>{segment.unroundedNumerator}</td>
                    <td className={ui.td}>
                      {formatMinorAmount(segment.amountMinor, segment.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModuleCard>

      <ModuleCard title={copy.approvedRecords}>
        {workspace.detail.records.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.noEligibleApprovedWork}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.reportingDate}</th>
                  <th className={ui.th}>{copy.session}</th>
                  <th className={ui.th}>{copy.duration}</th>
                  <th className={ui.th}>{copy.usedForHourly}</th>
                  <th className={ui.th}>{copy.usedForTraining}</th>
                </tr>
              </thead>
              <tbody>
                {workspace.detail.records.map((record) => (
                  <tr key={record.id} className={ui.tr}>
                    <td className={ui.td}>{record.reportingDate}</td>
                    <td className={ui.td}>{record.sessionLabel ?? copy.noAmount}</td>
                    <td className={ui.td}>{formatMonthlyHours(record.durationMinutes)}</td>
                    <td className={ui.td}>{record.usedForHourly ? "Yes" : "No"}</td>
                    <td className={ui.td}>{record.usedForTraining ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModuleCard>

      <ModuleCard title={copy.eligibleSessions}>
        {workspace.detail.sessions.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.noAmount}</p>
        ) : (
          <div className={ui.tableWrap}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.reportingDate}</th>
                  <th className={ui.th}>{copy.session}</th>
                  <th className={ui.th}>{copy.ratesUsed}</th>
                </tr>
              </thead>
              <tbody>
                {workspace.detail.sessions.map((session) => (
                  <tr key={session.sessionId} className={ui.tr}>
                    <td className={ui.td}>{session.reportingDate}</td>
                    <td className={ui.td}>{session.sessionLabel ?? session.sessionId}</td>
                    <td className={ui.td}>
                      {formatMinorAmount(session.rateMinor, session.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {workspace.detail.pageCount > 1 ? (
          <div className="mt-4 flex items-center gap-4 text-sm">
            {filters.page > 1 ? (
              <Link
                href={compensationPreviewDetailHref(
                  preview.coachId,
                  overviewFilters,
                  filters.page - 1
                )}
                className={ui.link}
              >
                {copy.previousPage}
              </Link>
            ) : null}
            <span className="text-content-muted">
              {filters.page} / {workspace.detail.pageCount}
            </span>
            {filters.page < workspace.detail.pageCount ? (
              <Link
                href={compensationPreviewDetailHref(
                  preview.coachId,
                  overviewFilters,
                  filters.page + 1
                )}
                className={ui.link}
              >
                {copy.nextPage}
              </Link>
            ) : null}
          </div>
        ) : null}
      </ModuleCard>

      <ModuleCard title={copy.warnings}>
        {preview.warnings.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.noAmount}</p>
        ) : (
          <ul className="list-disc space-y-2 pl-5 text-sm text-content-muted">
            {preview.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-sm text-content-muted">{copy.additiveNote}</p>
      </ModuleCard>
    </div>
  );
}

function AmountFigure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-panel bg-panel-inset px-4 py-4">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-content-subtle">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold text-heading">{value}</p>
    </div>
  );
}
