/**
 * C6 normalized report models.
 *
 * Work-hour totals come from the C4b aggregator. Compensation previews come
 * from the C5b engine. Approved amounts come from stored C5c snapshots.
 * This module does not calculate a second set of compensation amounts.
 */

import { formatMinorAmount } from "@/app/dashboard/coaches/_lib/coach-compensation";
import {
  coachReportMessages,
  type CoachReportMessages,
} from "@/app/dashboard/coaches/_lib/coach-reports-i18n";
import {
  aggregateMonthlyWorkHours,
  formatMonthlyHours,
  reportingDate,
  type MonthlyWorkFilters,
  type MonthlyWorkSourceRecord,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";
import {
  formatWorkInstant,
  localTimeFromInstant,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { currencyMinorScale } from "@/app/dashboard/payments/_lib/money";
import type {
  CoachCompensationPreview,
  CompensationPreviewSummary,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";
import type { CompensationRecordStatus } from "@/app/dashboard/coaches/_lib/coach-compensation-approval";

export const COACH_REPORT_KINDS = [
  "individual-work-hours",
  "monthly-work-hours",
  "compensation-preview",
  "approved-compensation",
  "compensation-history",
] as const;

export type CoachReportKind = (typeof COACH_REPORT_KINDS)[number];

export const COACH_REPORT_EXPORT_ROW_LIMIT = 20000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FORMULA_PREFIX = /^[=+\-@|]/;

export type CoachReportFilters = {
  kind: CoachReportKind;
  year: number;
  month: number;
  coachId: string | null;
  workStatus: "all" | "approved" | "submitted" | "rejected";
  compensationStatus: "all" | CompensationRecordStatus;
};

export type ReportCell = {
  text: string;
  number?: number | null;
  date?: string | null;
  moneyMinor?: string | null;
  currency?: string | null;
};

export type ReportTable = {
  name: string;
  columns: Array<{ key: string; label: string; kind: "text" | "number" | "date" | "money" }>;
  rows: Array<Record<string, ReportCell>>;
};

export type CoachReportDocument = {
  kind: CoachReportKind;
  filenameStem: string;
  landscape: boolean;
  classification: string;
  title: string;
  clubName: string;
  periodLabel: string;
  timeZone: string;
  generatedAt: string;
  banner: string | null;
  emptyMessage: string | null;
  notes: string[];
  summary: Array<{ label: string; value: string }>;
  tables: ReportTable[];
};

export type ApprovedCompensationSource = {
  id: string;
  clubId: string;
  coachId: string;
  coachName: string;
  year: number;
  month: number;
  currency: string;
  model: string;
  status: CompensationRecordStatus;
  version: number;
  fingerprint: string;
  fixedMinor: string | null;
  hourlyMinor: string | null;
  perTrainingMinor: string | null;
  totalMinor: string;
  snapshotTotalMinor: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  rejectedAt: string | null;
  rejectedByName: string | null;
  rejectionReason: string | null;
  correctionReason: string | null;
  supersedesRecordId: string | null;
  supersededByRecordId: string | null;
  createdAt: string;
};

export type CompensationAuditSource = {
  id: string;
  recordId: string;
  coachName: string;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  reason: string | null;
  actorName: string;
  createdAt: string;
};

export function isCoachReportKind(value: string): value is CoachReportKind {
  return (COACH_REPORT_KINDS as readonly string[]).includes(value);
}

export function parseCoachReportFilters(
  input: {
    report?: string;
    year?: string;
    month?: string;
    coach?: string;
    status?: string;
    compensationStatus?: string;
  },
  current: { year: number; month: number }
): CoachReportFilters | { error: string } {
  const kindRaw = input.report?.trim() || "monthly-work-hours";
  if (!isCoachReportKind(kindRaw)) {
    return { error: "Report type is invalid." };
  }
  const year = parseBounded(input.year, 2000, 2100) ?? current.year;
  const month = parseBounded(input.month, 1, 12) ?? current.month;
  const coach = input.coach?.trim() ?? "";
  if (coach && coach !== "all" && !UUID_RE.test(coach)) {
    return { error: "Coach filter is invalid." };
  }
  const workStatus = input.status?.trim() || "all";
  if (
    workStatus !== "all" &&
    workStatus !== "approved" &&
    workStatus !== "submitted" &&
    workStatus !== "rejected"
  ) {
    return { error: "Work-record status is invalid." };
  }
  const compensationStatus = input.compensationStatus?.trim() || "all";
  if (
    compensationStatus !== "all" &&
    compensationStatus !== "draft" &&
    compensationStatus !== "approved" &&
    compensationStatus !== "rejected" &&
    compensationStatus !== "superseded"
  ) {
    return { error: "Compensation status is invalid." };
  }
  if (kindRaw === "individual-work-hours" && (!coach || coach === "all")) {
    return { error: "Select a coach for the individual work-hours report." };
  }
  return {
    kind: kindRaw,
    year,
    month,
    coachId: coach && coach !== "all" ? coach : null,
    workStatus,
    compensationStatus,
  };
}

export function sanitizeReportText(value: string): string {
  if (!value) return value;
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

export function coachReportFilename(
  document: CoachReportDocument,
  extension: "pdf" | "xlsx"
): string {
  return `${document.filenameStem}.${extension}`;
}

export function exactMinorText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value)) return null;
    return String(value);
  }
  const text = String(value).trim();
  if (!/^-?\d+$/.test(text)) return null;
  return text.replace(/^(-?)0+(\d)/, "$1$2");
}

export function exactMajorDecimal(minor: string, currency: string): string | null {
  if (!/^-?\d+$/.test(minor) || !currency) return null;
  const scale = currencyMinorScale(currency);
  const negative = minor.startsWith("-");
  const digits = (negative ? minor.slice(1) : minor).replace(/^0+(?=\d)/, "") || "0";
  if (scale === 0) return `${negative && digits !== "0" ? "-" : ""}${digits}`;
  const padded = digits.padStart(scale + 1, "0");
  const whole = padded.slice(0, -scale).replace(/^0+(?=\d)/, "") || "0";
  const fraction = padded.slice(-scale);
  return `${negative && !(whole === "0" && /^0+$/.test(fraction)) ? "-" : ""}${whole}.${fraction}`;
}

export function safeExcelMoney(minor: string | null): number | string | null {
  if (minor === null) return null;
  if (!/^-?\d+$/.test(minor)) return minor;
  const asNumber = Number(minor);
  if (Number.isSafeInteger(asNumber) && String(asNumber) === minor) {
    return asNumber;
  }
  return minor;
}

export function formatReportMoney(minor: string | null, currency: string): string {
  if (minor === null || !currency) return "—";
  const asNumber = Number(minor);
  if (Number.isSafeInteger(asNumber) && String(asNumber) === minor) {
    return formatMinorAmount(asNumber, currency);
  }
  return `${minor} ${currency} minor units`;
}

export function periodLabel(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function parseBounded(value: string | undefined, min: number, max: number) {
  if (!value || !/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function textCell(value: string): ReportCell {
  return { text: value };
}

function numberCell(value: number): ReportCell {
  return { text: String(value), number: value };
}

function dateCell(value: string | null): ReportCell {
  return { text: value || "—", date: value };
}

function moneyCell(minor: string | null, currency: string): ReportCell {
  return {
    text: formatReportMoney(minor, currency),
    moneyMinor: minor,
    currency,
  };
}

function hoursCell(minutes: number): ReportCell {
  return { text: formatMonthlyHours(minutes), number: minutes };
}

function statusLabel(status: string, copy: CoachReportMessages): string {
  if (status === "approved") return copy.approved;
  if (status === "submitted") return copy.submitted;
  if (status === "rejected") return copy.rejected;
  if (status === "draft") return copy.draft;
  if (status === "superseded") return copy.superseded;
  return status;
}

function safeFilenamePart(value: string): string {
  const cleaned = value
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return cleaned || "coach";
}

function collectAllWorkDetails(
  records: MonthlyWorkSourceRecord[],
  clubId: string,
  filters: MonthlyWorkFilters
) {
  const first = aggregateMonthlyWorkHours(records, clubId, { ...filters, page: 1 });
  const details = [...first.details];
  for (let page = 2; page <= first.pageCount; page += 1) {
    details.push(
      ...aggregateMonthlyWorkHours(records, clubId, { ...filters, page }).details
    );
  }
  return { overview: first, details };
}

export function buildWorkHoursReport(input: {
  kind: "individual-work-hours" | "monthly-work-hours";
  clubId: string;
  clubName: string;
  timeZone: string;
  generatedAt: string;
  coachName: string | null;
  coachFilePart: string | null;
  records: MonthlyWorkSourceRecord[];
  filters: MonthlyWorkFilters;
  locale?: string | null;
  terminology?: string | null;
}): CoachReportDocument {
  const copy = coachReportMessages(input.locale, input.terminology);
  const { overview, details } = collectAllWorkDetails(
    input.records,
    input.clubId,
    input.filters
  );
  const period = periodLabel(input.filters.year, input.filters.month);
  const individual = input.kind === "individual-work-hours";
  const stem = individual
    ? `ABASA_Coach_Work_Hours_${period}_${safeFilenamePart(input.coachFilePart || "coach")}`
    : `ABASA_Work_Hours_${period}`;

  const summaryRows = overview.coaches.map((coach) => ({
    coach: textCell(coach.coachName),
    approved: hoursCell(coach.approvedMinutes),
    approvedMinutes: numberCell(coach.approvedMinutes),
    submitted: hoursCell(coach.submittedMinutes),
    submittedMinutes: numberCell(coach.submittedMinutes),
    rejected: hoursCell(coach.rejectedMinutes),
    rejectedMinutes: numberCell(coach.rejectedMinutes),
    recorded: hoursCell(coach.recordedMinutes),
    recordedMinutes: numberCell(coach.recordedMinutes),
    records: numberCell(coach.recordCount),
  }));

  const detailRows = details.map((record) => ({
    coach: textCell(record.coachName),
    date: dateCell(reportingDate(record)),
    session: textCell(record.sessionLabel || "—"),
    group: textCell(record.groupName || "—"),
    start: textCell(localTimeFromInstant(record.startedAt, input.timeZone) || "—"),
    end: textCell(
      record.endedAt ? localTimeFromInstant(record.endedAt, input.timeZone) || "—" : "—"
    ),
    duration: numberCell(record.durationMinutes ?? 0),
    status: textCell(statusLabel(String(record.status), copy)),
    review: textCell(
      record.status === "rejected"
        ? record.rejectionReason || "—"
        : record.approvedAt
          ? formatWorkInstant(record.approvedAt, input.timeZone)
          : "—"
    ),
  }));

  return {
    kind: input.kind,
    filenameStem: stem,
    landscape: true,
    classification: copy.workHoursReport,
    title: individual ? copy.individualWorkHours : copy.monthlyWorkHours,
    clubName: input.clubName,
    periodLabel: period,
    timeZone: input.timeZone,
    generatedAt: input.generatedAt,
    banner: null,
    emptyMessage: details.length === 0 ? copy.empty : null,
    notes: [copy.minutesCanonical],
    summary: [
      ...(individual && input.coachName
        ? [{ label: copy.coach, value: input.coachName }]
        : []),
      { label: copy.approvedHours, value: formatMonthlyHours(overview.summary.approvedMinutes) },
      { label: copy.submittedHours, value: formatMonthlyHours(overview.summary.submittedMinutes) },
      { label: copy.rejectedHours, value: formatMonthlyHours(overview.summary.rejectedMinutes) },
      { label: copy.recordedHours, value: formatMonthlyHours(overview.summary.recordedMinutes) },
      { label: copy.recordCount, value: String(overview.summary.recordCount) },
    ],
    tables: [
      {
        name: copy.summary,
        columns: [
          { key: "coach", label: copy.coachName, kind: "text" },
          { key: "approved", label: copy.approvedHours, kind: "text" },
          { key: "approvedMinutes", label: copy.approvedMinutes, kind: "number" },
          { key: "submitted", label: copy.submittedHours, kind: "text" },
          { key: "submittedMinutes", label: copy.submittedMinutes, kind: "number" },
          { key: "rejected", label: copy.rejectedHours, kind: "text" },
          { key: "rejectedMinutes", label: copy.rejectedMinutes, kind: "number" },
          { key: "recorded", label: copy.recordedHours, kind: "text" },
          { key: "recordedMinutes", label: copy.recordedMinutes, kind: "number" },
          { key: "records", label: copy.recordCount, kind: "number" },
        ],
        rows: summaryRows,
      },
      {
        name: copy.details,
        columns: [
          { key: "coach", label: copy.coachName, kind: "text" },
          { key: "date", label: copy.trainingDate, kind: "date" },
          { key: "session", label: copy.trainingSession, kind: "text" },
          { key: "group", label: copy.group, kind: "text" },
          { key: "start", label: copy.startTime, kind: "text" },
          { key: "end", label: copy.endTime, kind: "text" },
          { key: "duration", label: copy.duration, kind: "number" },
          { key: "status", label: copy.status, kind: "text" },
          { key: "review", label: copy.review, kind: "text" },
        ],
        rows: detailRows,
      },
    ],
  };
}

export function buildCompensationPreviewReport(input: {
  clubName: string;
  timeZone: string;
  generatedAt: string;
  year: number;
  month: number;
  previews: CoachCompensationPreview[];
  summary: CompensationPreviewSummary;
  locale?: string | null;
  terminology?: string | null;
}): CoachReportDocument {
  const copy = coachReportMessages(input.locale, input.terminology);
  const period = periodLabel(input.year, input.month);
  const incomplete = input.previews.some((preview) =>
    preview.status === "no_agreement" ||
    preview.status === "missing_agreement_coverage" ||
    preview.status === "configuration_conflict" ||
    preview.status === "review_required"
  );
  const calculated = input.previews.filter(
    (preview) => preview.status === "calculated" || preview.status === "no_eligible_approved_work"
  );
  const totals = input.summary.totalsByCurrency
    .map((item) => formatReportMoney(String(item.totalMinor), item.currency))
    .join("; ");

  const summaryRows = input.previews.map((preview) => ({
    coach: textCell(preview.coachName),
    model: textCell(preview.modelLabel || preview.model || "—"),
    currency: textCell(preview.currency || "—"),
    agreements: textCell(
      preview.agreements
        .map((agreement) => `${agreement.effectiveStart}–${agreement.effectiveEnd || "open"}`)
        .join(", ") || "—"
    ),
    fixed: moneyCell(
      preview.fixedMinor === null ? null : String(preview.fixedMinor),
      preview.currency || ""
    ),
    hourly: moneyCell(
      preview.hourlyMinor === null ? null : String(preview.hourlyMinor),
      preview.currency || ""
    ),
    training: moneyCell(
      preview.perTrainingMinor === null ? null : String(preview.perTrainingMinor),
      preview.currency || ""
    ),
    total: moneyCell(
      preview.totalMinor === null ? null : String(preview.totalMinor),
      preview.currency || ""
    ),
    status: textCell(preview.status),
    warnings: textCell(preview.warnings.join(" ") || "—"),
  }));

  const detailRows = input.previews.flatMap((preview) =>
    preview.usedRecords.map((record) => ({
      coach: textCell(preview.coachName),
      date: dateCell(record.reportingDate),
      duration: numberCell(record.durationMinutes),
      session: textCell(record.sessionLabel || "—"),
      hourly: textCell(record.usedForHourly ? copy.hourly : "—"),
      training: textCell(record.usedForTraining ? copy.perTraining : "—"),
    }))
  );

  const reviewRows = input.previews
    .filter((preview) => preview.warnings.length > 0 || preview.totalMinor === null)
    .map((preview) => ({
      coach: textCell(preview.coachName),
      status: textCell(preview.status),
      warnings: textCell(preview.warnings.join(" ") || preview.status),
    }));

  return {
    kind: "compensation-preview",
    filenameStem: `ABASA_Coach_Compensation_Preview_${period}`,
    landscape: true,
    classification: copy.previewReport,
    title: copy.compensationPreview,
    clubName: input.clubName,
    periodLabel: period,
    timeZone: input.timeZone,
    generatedAt: input.generatedAt,
    banner: copy.notApproved,
    emptyMessage: input.previews.length === 0 ? copy.empty : null,
    notes: [
      incomplete ? copy.incompletePreview : "",
      calculated.length === 0 && input.previews.length > 0 ? copy.incompletePreview : "",
    ].filter(Boolean),
    summary: [
      {
        label: copy.previewTotal,
        value:
          calculated.length === 0
            ? copy.incompletePreview
            : totals || copy.incompletePreview,
      },
      { label: copy.recordCount, value: String(input.summary.coachCount) },
    ],
    tables: [
      {
        name: "Preview Summary",
        columns: [
          { key: "coach", label: copy.coachName, kind: "text" },
          { key: "model", label: copy.model, kind: "text" },
          { key: "currency", label: copy.currency, kind: "text" },
          { key: "agreements", label: copy.agreements, kind: "text" },
          { key: "fixed", label: copy.fixed, kind: "money" },
          { key: "hourly", label: copy.hourly, kind: "money" },
          { key: "training", label: copy.perTraining, kind: "money" },
          { key: "total", label: copy.previewTotal, kind: "money" },
          { key: "status", label: copy.calculationStatus, kind: "text" },
          { key: "warnings", label: copy.warnings, kind: "text" },
        ],
        rows: summaryRows,
      },
      {
        name: "Calculation Details",
        columns: [
          { key: "coach", label: copy.coachName, kind: "text" },
          { key: "date", label: copy.trainingDate, kind: "date" },
          { key: "duration", label: copy.duration, kind: "number" },
          { key: "session", label: copy.trainingSession, kind: "text" },
          { key: "hourly", label: copy.hourly, kind: "text" },
          { key: "training", label: copy.perTraining, kind: "text" },
        ],
        rows: detailRows,
      },
      {
        name: copy.reviewItems,
        columns: [
          { key: "coach", label: copy.coachName, kind: "text" },
          { key: "status", label: copy.calculationStatus, kind: "text" },
          { key: "warnings", label: copy.warnings, kind: "text" },
        ],
        rows: reviewRows,
      },
    ],
  };
}

function snapshotAmount(record: ApprovedCompensationSource): string {
  return record.snapshotTotalMinor ?? record.totalMinor;
}

export function currentApprovedTotals(records: ApprovedCompensationSource[]) {
  const totals = new Map<string, bigint>();
  for (const record of records) {
    if (record.status !== "approved") continue;
    const minor = exactMinorText(snapshotAmount(record));
    if (minor === null) continue;
    totals.set(record.currency, (totals.get(record.currency) ?? BigInt(0)) + BigInt(minor));
  }
  return Array.from(totals.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, total]) => ({ currency, totalMinor: total.toString() }));
}

export function buildApprovedCompensationReport(input: {
  clubName: string;
  timeZone: string;
  generatedAt: string;
  year: number;
  month: number;
  records: ApprovedCompensationSource[];
  statusFilter?: "all" | CompensationRecordStatus;
  locale?: string | null;
  terminology?: string | null;
}): CoachReportDocument {
  const copy = coachReportMessages(input.locale, input.terminology);
  const period = periodLabel(input.year, input.month);
  const statusFilter = input.statusFilter ?? "all";
  const visible = statusFilter === "all"
    ? input.records
    : input.records.filter((record) => record.status === statusFilter);
  const current = visible.filter((record) => record.status === "approved");
  const historical = visible.filter((record) => record.status !== "approved");
  const totals = currentApprovedTotals(input.records);
  const byId = new Map(input.records.map((record) => [record.id, record]));

  const rowFor = (record: ApprovedCompensationSource) => {
    const replacement = record.supersededByRecordId
      ? byId.get(record.supersededByRecordId)
      : null;
    const amount = snapshotAmount(record);
    return {
      coach: textCell(record.coachName),
      period: textCell(periodLabel(record.year, record.month)),
      currency: textCell(record.currency),
      model: textCell(record.model),
      fixed: moneyCell(record.fixedMinor, record.currency),
      hourly: moneyCell(record.hourlyMinor, record.currency),
      training: moneyCell(record.perTrainingMinor, record.currency),
      total: moneyCell(amount, record.currency),
      approvedAt: textCell(
        record.approvedAt ? formatWorkInstant(record.approvedAt, input.timeZone) : "—"
      ),
      approver: textCell(record.approvedByName || "—"),
      version: numberCell(record.version),
      status: textCell(statusLabel(record.status, copy)),
      snapshot: textCell(record.fingerprint || record.id),
      replacement: textCell(
        replacement
          ? `${replacement.coachName} v${replacement.version} ${statusLabel(replacement.status, copy)}`
          : "—"
      ),
    };
  };

  const columns = [
    { key: "coach", label: copy.coachName, kind: "text" as const },
    { key: "period", label: copy.period, kind: "text" as const },
    { key: "currency", label: copy.currency, kind: "text" as const },
    { key: "model", label: copy.model, kind: "text" as const },
    { key: "fixed", label: copy.fixed, kind: "money" as const },
    { key: "hourly", label: copy.hourly, kind: "money" as const },
    { key: "training", label: copy.perTraining, kind: "money" as const },
    { key: "total", label: copy.approvedTotal, kind: "money" as const },
    { key: "approvedAt", label: copy.approvedAt, kind: "text" as const },
    { key: "approver", label: copy.approver, kind: "text" as const },
    { key: "version", label: copy.version, kind: "number" as const },
    { key: "status", label: copy.status, kind: "text" as const },
    { key: "snapshot", label: copy.snapshot, kind: "text" as const },
    { key: "replacement", label: copy.replacement, kind: "text" as const },
  ];

  return {
    kind: "approved-compensation",
    filenameStem: `ABASA_Approved_Compensation_${period}`,
    landscape: true,
    classification: copy.approvedReport,
    title: copy.approvedCompensation,
    clubName: input.clubName,
    periodLabel: period,
    timeZone: input.timeZone,
    generatedAt: input.generatedAt,
    banner: null,
    emptyMessage: visible.length === 0 ? copy.empty : null,
    notes: [],
    summary: [
      {
        label: copy.currentApproved,
        value:
          totals.length === 0
            ? copy.noCurrentApproved
            : totals
                .map((item) => formatReportMoney(item.totalMinor, item.currency))
                .join("; "),
      },
    ],
    tables: [
      {
        name: "Approved Summary",
        columns: [
          { key: "currency", label: copy.currency, kind: "text" },
          { key: "total", label: copy.currentApproved, kind: "money" },
        ],
        rows: totals.map((item) => ({
          currency: textCell(item.currency),
          total: moneyCell(item.totalMinor, item.currency),
        })),
      },
      {
        name: "Approved Records",
        columns,
        rows: current.map(rowFor),
      },
      {
        name: copy.historicalVersions,
        columns,
        rows: historical.map(rowFor),
      },
    ],
  };
}

export function buildCompensationHistoryReport(input: {
  clubName: string;
  timeZone: string;
  generatedAt: string;
  year: number;
  month: number;
  records: ApprovedCompensationSource[];
  audit: CompensationAuditSource[];
  statusFilter?: "all" | CompensationRecordStatus;
  locale?: string | null;
  terminology?: string | null;
}): CoachReportDocument {
  const copy = coachReportMessages(input.locale, input.terminology);
  const period = periodLabel(input.year, input.month);
  const statusFilter = input.statusFilter ?? "all";
  const byId = new Map(input.records.map((record) => [record.id, record]));
  const visible = statusFilter === "all"
    ? input.records
    : input.records.filter((record) => record.status === statusFilter);
  const visibleIds = new Set(visible.map((record) => record.id));
  const ordered = visible.slice().sort((left, right) => {
    const byCoach = left.coachName.localeCompare(right.coachName, "en", { sensitivity: "base" });
    if (byCoach !== 0) return byCoach;
    if (left.version !== right.version) return left.version - right.version;
    return left.id.localeCompare(right.id);
  });

  return {
    kind: "compensation-history",
    filenameStem: `ABASA_Compensation_History_${period}`,
    landscape: true,
    classification: copy.historyReport,
    title: copy.compensationHistory,
    clubName: input.clubName,
    periodLabel: period,
    timeZone: input.timeZone,
    generatedAt: input.generatedAt,
    banner: null,
    emptyMessage: ordered.length === 0 && input.audit.length === 0 ? copy.empty : null,
    notes: [copy.historyNotPayable],
    summary: [
      { label: copy.recordCount, value: String(ordered.length) },
      {
        label: copy.auditEvents,
        value: String(input.audit.filter((event) => visibleIds.has(event.recordId)).length),
      },
    ],
    tables: [
      {
        name: copy.compensationHistory,
        columns: [
          { key: "coach", label: copy.coachName, kind: "text" },
          { key: "period", label: copy.period, kind: "text" },
          { key: "version", label: copy.version, kind: "number" },
          { key: "status", label: copy.status, kind: "text" },
          { key: "currency", label: copy.currency, kind: "text" },
          { key: "original", label: copy.originalAmount, kind: "money" },
          { key: "replacement", label: copy.replacementAmount, kind: "money" },
          { key: "reason", label: copy.correctionReason, kind: "text" },
          { key: "approval", label: copy.approvedAt, kind: "text" },
          { key: "actor", label: copy.actor, kind: "text" },
        ],
        rows: ordered.map((record) => {
          const replacement = record.supersededByRecordId
            ? byId.get(record.supersededByRecordId)
            : null;
          return {
            coach: textCell(record.coachName),
            period: textCell(periodLabel(record.year, record.month)),
            version: numberCell(record.version),
            status: textCell(statusLabel(record.status, copy)),
            currency: textCell(record.currency),
            original: moneyCell(snapshotAmount(record), record.currency),
            replacement: moneyCell(
              replacement ? snapshotAmount(replacement) : null,
              replacement?.currency || record.currency
            ),
            reason: textCell(record.correctionReason || record.rejectionReason || "—"),
            approval: textCell(
              record.approvedAt
                ? formatWorkInstant(record.approvedAt, input.timeZone)
                : record.rejectedAt
                  ? formatWorkInstant(record.rejectedAt, input.timeZone)
                  : "—"
            ),
            actor: textCell(record.approvedByName || record.rejectedByName || "—"),
          };
        }),
      },
      {
        name: copy.auditEvents,
        columns: [
          { key: "coach", label: copy.coachName, kind: "text" },
          { key: "action", label: copy.auditAction, kind: "text" },
          { key: "previous", label: copy.status, kind: "text" },
          { key: "next", label: copy.status, kind: "text" },
          { key: "reason", label: copy.correctionReason, kind: "text" },
          { key: "actor", label: copy.actor, kind: "text" },
          { key: "timestamp", label: copy.timestamp, kind: "text" },
        ],
        rows: input.audit.filter((event) => visibleIds.has(event.recordId)).map((event) => ({
          coach: textCell(event.coachName),
          action: textCell(event.action),
          previous: textCell(event.previousStatus || "—"),
          next: textCell(event.newStatus || "—"),
          reason: textCell(event.reason || "—"),
          actor: textCell(event.actorName),
          timestamp: textCell(
            event.createdAt ? formatWorkInstant(event.createdAt, input.timeZone) : "—"
          ),
        })),
      },
    ],
  };
}
