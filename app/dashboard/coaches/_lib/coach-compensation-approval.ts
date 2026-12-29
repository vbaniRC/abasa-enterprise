/**
 * C5c compensation approval helpers.
 *
 * Amounts come only from the C5b preview engine. This module builds the
 * persisted snapshot, the calculation fingerprint, and the overview filters.
 * It does not pay compensation or edit an approved snapshot.
 */

import {
  calculateCoachCompensationPreview,
  type CoachCompensationPreview,
  type CompensationPreviewAgreement,
  type CompensationPreviewCoach,
  type CompensationPreviewSession,
  type CompensationPreviewWorkRecord,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";
import { monthDateBounds, reportingDate } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";

export const COMPENSATION_APPROVAL_PAGE_SIZE = 50;
export const COMPENSATION_APPROVAL_AUDIT_LIMIT = 100;
export const COMPENSATION_ENGINE = "c5b-monthly-compensation-preview";
export const COMPENSATION_ENGINE_VERSION = "c5b-1";
export const COMPENSATION_ROUNDING_POLICY = "half-away-from-zero";

export const COMPENSATION_RECORD_STATUSES = [
  "draft",
  "approved",
  "rejected",
  "superseded",
] as const;

export type CompensationRecordStatus = (typeof COMPENSATION_RECORD_STATUSES)[number];

export type CompensationApprovalStatusFilter =
  | "all"
  | "none"
  | CompensationRecordStatus;

export type CompensationApprovalFilters = {
  year: number;
  month: number;
  coachId: string | null;
  status: CompensationApprovalStatusFilter;
  page: number;
};

export type CompensationSnapshot = {
  engine: typeof COMPENSATION_ENGINE;
  engineVersion: typeof COMPENSATION_ENGINE_VERSION;
  roundingPolicy: typeof COMPENSATION_ROUNDING_POLICY;
  coachId: string;
  reportingYear: number;
  reportingMonth: number;
  clubTimeZone: string;
  currency: string;
  model: string;
  calculationStatus: string;
  calculatedAt: string;
  fixedMinor: number | null;
  hourlyMinor: number | null;
  perTrainingMinor: number | null;
  totalMinor: number;
  approvedMinutes: number;
  eligibleSessionCount: number;
  agreements: Array<{
    id: string;
    model: string;
    currency: string;
    monthlyAmountMinor: number | null;
    hourlyRateMinor: number | null;
    perTrainingRateMinor: number | null;
    effectiveStart: string;
    effectiveEnd: string | null;
  }>;
  fixedSegments: CoachCompensationPreview["fixedSegments"];
  hourlySegments: CoachCompensationPreview["hourlySegments"];
  trainingUnits: CoachCompensationPreview["trainingUnits"];
  usedRecords: CoachCompensationPreview["usedRecords"];
  approvedWorkRecordIds: string[];
  eligibleSessionIds: string[];
  warnings: string[];
};

export type DraftEligibility =
  | { ok: true; snapshot: CompensationSnapshot; fingerprint: string }
  | { ok: false; code: string; message: string };

const DRAFTABLE_STATUSES = new Set(["calculated", "no_eligible_approved_work"]);

export function compensationApprovalHref(filters: CompensationApprovalFilters) {
  const params = new URLSearchParams();
  params.set("year", String(filters.year));
  params.set("month", String(filters.month));
  if (filters.coachId) params.set("coach", filters.coachId);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.page > 1) params.set("page", String(filters.page));
  return `/dashboard/coaches/compensation/approval?${params.toString()}`;
}

export function compensationApprovalDetailHref(
  recordId: string,
  filters: CompensationApprovalFilters
) {
  const params = new URLSearchParams();
  params.set("year", String(filters.year));
  params.set("month", String(filters.month));
  if (filters.coachId) params.set("coach", filters.coachId);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.page > 1) params.set("page", String(filters.page));
  return `/dashboard/coaches/compensation/approval/${recordId}?${params.toString()}`;
}

export function parseCompensationApprovalFilters(
  input: {
    year?: string;
    month?: string;
    coach?: string;
    status?: string;
    page?: string;
  },
  timeZone: string,
  now = new Date()
): CompensationApprovalFilters {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const currentYear = Number(parts.find((part) => part.type === "year")?.value);
  const currentMonth = Number(parts.find((part) => part.type === "month")?.value);
  const year = Number(input.year);
  const month = Number(input.month);
  const page = Number(input.page);
  const status = input.status;
  const allowed: CompensationApprovalStatusFilter[] = [
    "all",
    "none",
    "draft",
    "approved",
    "rejected",
    "superseded",
  ];

  return {
    year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : currentYear,
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : currentMonth,
    coachId: input.coach?.trim() ? input.coach.trim() : null,
    status: allowed.includes(status as CompensationApprovalStatusFilter)
      ? (status as CompensationApprovalStatusFilter)
      : "all",
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

function sortedUnique(ids: string[]) {
  return Array.from(new Set(ids)).sort((left, right) => left.localeCompare(right));
}

export function buildCompensationSnapshot(input: {
  preview: CoachCompensationPreview;
  year: number;
  month: number;
  timeZone: string;
  calculatedAt: string;
}): CompensationSnapshot | null {
  const preview = input.preview;
  if (
    !preview.currency ||
    !preview.model ||
    preview.totalMinor === null ||
    !Number.isSafeInteger(preview.totalMinor)
  ) {
    return null;
  }

  const approvedWorkRecordIds = sortedUnique(
    preview.usedRecords.filter((record) => record.usedForHourly || record.usedForTraining).map((record) => record.id)
  );
  const eligibleSessionIds = sortedUnique(preview.trainingUnits.map((unit) => unit.sessionId));

  return {
    engine: COMPENSATION_ENGINE,
    engineVersion: COMPENSATION_ENGINE_VERSION,
    roundingPolicy: COMPENSATION_ROUNDING_POLICY,
    coachId: preview.coachId,
    reportingYear: input.year,
    reportingMonth: input.month,
    clubTimeZone: input.timeZone,
    currency: preview.currency,
    model: preview.model,
    calculationStatus: preview.status,
    calculatedAt: input.calculatedAt,
    fixedMinor: preview.fixedMinor,
    hourlyMinor: preview.hourlyMinor,
    perTrainingMinor: preview.perTrainingMinor,
    totalMinor: preview.totalMinor,
    approvedMinutes: preview.approvedMinutes,
    eligibleSessionCount: preview.eligibleSessionCount,
    agreements: preview.agreements.map((agreement) => ({
      id: agreement.id,
      model: agreement.model,
      currency: agreement.currency,
      monthlyAmountMinor: agreement.monthlyAmountMinor,
      hourlyRateMinor: agreement.hourlyRateMinor,
      perTrainingRateMinor: agreement.perTrainingRateMinor,
      effectiveStart: agreement.effectiveStart,
      effectiveEnd: agreement.effectiveEnd,
    })),
    fixedSegments: preview.fixedSegments,
    hourlySegments: preview.hourlySegments,
    trainingUnits: preview.trainingUnits,
    usedRecords: preview.usedRecords,
    approvedWorkRecordIds,
    eligibleSessionIds,
    warnings: preview.warnings,
  };
}

export function compensationCalculationCanonical(input: {
  clubId: string;
  coachId: string;
  year: number;
  month: number;
  timeZone: string;
  agreements: CompensationPreviewAgreement[];
  records: CompensationPreviewWorkRecord[];
  sessions: CompensationPreviewSession[];
}) {
  const bounds = monthDateBounds(input.year, input.month);
  const agreements = input.agreements
    .filter((agreement) => agreement.clubId === input.clubId && agreement.coachId === input.coachId)
    .slice()
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((agreement) => [
      agreement.id,
      agreement.model,
      agreement.currency,
      agreement.monthlyAmountMinor,
      agreement.hourlyRateMinor,
      agreement.perTrainingRateMinor,
      agreement.effectiveStart,
      agreement.effectiveEnd,
      agreement.voidedAt,
    ]);

  const sessions = input.sessions
    .filter((session) => session.clubId === input.clubId)
    .slice()
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((session) => [
      session.id,
      session.sessionDate,
      session.status,
      session.cancelledAt,
    ]);

  const records = input.records
    .filter((record) => {
      if (record.clubId !== input.clubId || record.coachId !== input.coachId) return false;
      const date = reportingDate(record);
      return date >= bounds.start && date < bounds.endExclusive;
    })
    .slice()
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((record) => [
      record.id,
      record.status,
      record.durationMinutes,
      record.workDate,
      record.sessionDate,
      record.trainingSessionId,
      record.workType,
    ]);

  return JSON.stringify({
    engine: COMPENSATION_ENGINE,
    engineVersion: COMPENSATION_ENGINE_VERSION,
    roundingPolicy: COMPENSATION_ROUNDING_POLICY,
    clubId: input.clubId,
    coachId: input.coachId,
    year: input.year,
    month: input.month,
    timeZone: input.timeZone,
    agreements,
    records,
    sessions,
  });
}

export function evaluateDraftEligibility(input: {
  clubId: string;
  year: number;
  month: number;
  timeZone: string;
  coach: CompensationPreviewCoach;
  agreements: CompensationPreviewAgreement[];
  records: CompensationPreviewWorkRecord[];
  sessions: CompensationPreviewSession[];
  calculatedAt?: string;
}): DraftEligibility {
  const preview = calculateCoachCompensationPreview({
    clubId: input.clubId,
    year: input.year,
    month: input.month,
    coach: input.coach,
    agreements: input.agreements,
    records: input.records,
    sessions: input.sessions,
  });

  if (!DRAFTABLE_STATUSES.has(preview.status)) {
    const message =
      preview.status === "no_agreement"
        ? "No compensation agreement covers this month."
        : preview.status === "missing_agreement_coverage"
          ? "Agreement coverage is incomplete. A draft cannot be generated."
          : preview.status === "configuration_conflict"
            ? "Compensation configuration conflict. A draft cannot be generated."
            : "This calculation requires review before a draft can be generated.";
    return { ok: false, code: preview.status, message };
  }

  const snapshot = buildCompensationSnapshot({
    preview,
    year: input.year,
    month: input.month,
    timeZone: input.timeZone,
    calculatedAt: input.calculatedAt ?? new Date().toISOString(),
  });
  if (!snapshot) {
    return {
      ok: false,
      code: "incomplete_amount",
      message: "The calculation did not produce an authoritative amount.",
    };
  }

  return {
    ok: true,
    snapshot,
    fingerprint: compensationCalculationCanonical({
      clubId: input.clubId,
      coachId: input.coach.id,
      year: input.year,
      month: input.month,
      timeZone: input.timeZone,
      agreements: input.agreements,
      records: input.records,
      sessions: input.sessions,
    }),
  };
}

export function approvalIsSelfApproval(
  actorProfileId: string | null | undefined,
  beneficiaryProfileId: string | null | undefined
) {
  return Boolean(actorProfileId && beneficiaryProfileId && actorProfileId === beneficiaryProfileId);
}

export function draftMatchesFreshCalculation(
  storedFingerprint: string,
  storedTotalMinor: number,
  fresh: DraftEligibility
) {
  return fresh.ok && fresh.fingerprint === storedFingerprint && fresh.snapshot.totalMinor === storedTotalMinor;
}

export type CompensationApprovalSummary = {
  coachCount: number;
  draftCount: number;
  approvedCount: number;
  draftTotalsByCurrency: Array<{ currency: string; totalMinor: number }>;
  approvedTotalsByCurrency: Array<{ currency: string; totalMinor: number }>;
};

export function summarizeCompensationApproval(
  rows: Array<{
    status: CompensationRecordStatus | "none";
    currency: string | null;
    draftMinor: number | null;
    approvedMinor: number | null;
    draftCurrency?: string | null;
    approvedCurrency?: string | null;
  }>
): CompensationApprovalSummary {
  const draftTotals = new Map<string, number>();
  const approvedTotals = new Map<string, number>();
  let draftCount = 0;
  let approvedCount = 0;

  for (const row of rows) {
    const draftCurrency = row.draftCurrency ?? row.currency;
    const approvedCurrency = row.approvedCurrency ?? row.currency;
    if (row.draftMinor !== null) draftCount += 1;
    if (row.approvedMinor !== null) approvedCount += 1;
    if (draftCurrency && row.draftMinor !== null) {
      draftTotals.set(draftCurrency, (draftTotals.get(draftCurrency) ?? 0) + row.draftMinor);
    }
    if (approvedCurrency && row.approvedMinor !== null) {
      approvedTotals.set(
        approvedCurrency,
        (approvedTotals.get(approvedCurrency) ?? 0) + row.approvedMinor
      );
    }
  }

  const toList = (totals: Map<string, number>) =>
    Array.from(totals.entries())
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([currency, totalMinor]) => ({ currency, totalMinor }));

  return {
    coachCount: rows.length,
    draftCount,
    approvedCount,
    draftTotalsByCurrency: toList(draftTotals),
    approvedTotalsByCurrency: toList(approvedTotals),
  };
}
