/**
 * C5b monthly coach compensation preview.
 *
 * This module is a read-only calculation. It does not create obligations,
 * approve compensation, or persist payable records.
 *
 * Date policy:
 * - Reporting month uses the training session date, matching C4b.
 * - work_date is used only when a session date is unavailable.
 * - Agreement effective dates are inclusive and interpreted as club-local dates.
 *
 * Eligibility:
 * - Hourly uses Approved work records and the current corrected duration.
 * - Per training counts a coach/session once, and only when an Approved
 *   TRAINING record exists for a session that is not cancelled.
 * - Submitted, rejected, draft, and open records never contribute.
 * - Fixed monthly does not require an Approved work record.
 *
 * Money:
 * - Amounts stay in C5a bigint minor units.
 * - Intermediate products use bigint rational arithmetic.
 * - Rounding is half away from zero, once per fixed agreement segment and
 *   once per hourly coach/rate/agreement segment.
 * - Different currencies are never summed.
 */

import {
  currentMonthInTimeZone,
  monthDateBounds,
  reportingDate,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";
import { isCompensationModel, modelLabel } from "@/app/dashboard/coaches/_lib/coach-compensation";

export const COMPENSATION_PREVIEW_PAGE_SIZE = 50;
export const COMPENSATION_PREVIEW_DETAIL_PAGE_SIZE = 50;

export const COMPENSATION_PREVIEW_STATUSES = [
  "calculated",
  "no_agreement",
  "no_eligible_approved_work",
  "missing_agreement_coverage",
  "configuration_conflict",
  "review_required",
] as const;

export type CompensationPreviewStatus =
  (typeof COMPENSATION_PREVIEW_STATUSES)[number];

export type CompensationPreviewStatusFilter =
  | "all"
  | CompensationPreviewStatus;

export type CompensationPreviewFilters = {
  year: number;
  month: number;
  coachId: string | null;
  status: CompensationPreviewStatusFilter;
  page: number;
};

export type CompensationPreviewCoach = {
  id: string;
  clubId: string;
  name: string;
};

export type CompensationPreviewAgreement = {
  id: string;
  clubId: string;
  coachId: string;
  model: string;
  currency: string;
  monthlyAmountMinor: number | null;
  hourlyRateMinor: number | null;
  perTrainingRateMinor: number | null;
  effectiveStart: string;
  effectiveEnd: string | null;
  voidedAt: string | null;
};

export type CompensationPreviewSession = {
  id: string;
  clubId: string;
  sessionDate: string | null;
  status: string | null;
  cancelledAt: string | null;
  label: string | null;
};

export type CompensationPreviewWorkRecord = {
  id: string;
  clubId: string;
  coachId: string;
  trainingSessionId: string | null;
  workType: string;
  sessionDate: string | null;
  workDate: string;
  durationMinutes: number | null;
  status: string;
  sessionLabel: string | null;
};

export type CompensationPreviewFixedSegment = {
  agreementId: string;
  currency: string;
  effectiveStart: string;
  effectiveEnd: string | null;
  segmentStart: string;
  segmentEnd: string;
  coveredDays: number;
  daysInMonth: number;
  monthlyAmountMinor: number;
  unroundedNumerator: string;
  amountMinor: number;
};

export type CompensationPreviewHourlySegment = {
  agreementId: string;
  currency: string;
  rateMinor: number;
  approvedMinutes: number;
  recordIds: string[];
  unroundedNumerator: string;
  amountMinor: number;
};

export type CompensationPreviewTrainingUnit = {
  sessionId: string;
  agreementId: string;
  currency: string;
  rateMinor: number;
  reportingDate: string;
  recordId: string;
  sessionLabel: string | null;
};

export type CompensationPreviewUsedRecord = {
  id: string;
  reportingDate: string;
  durationMinutes: number;
  workType: string;
  trainingSessionId: string | null;
  sessionLabel: string | null;
  agreementId: string | null;
  hourlyRateMinor: number | null;
  usedForHourly: boolean;
  usedForTraining: boolean;
};

export type CoachCompensationPreview = {
  coachId: string;
  coachName: string;
  model: string | null;
  modelLabel: string;
  currency: string | null;
  fixedMinor: number | null;
  hourlyMinor: number | null;
  perTrainingMinor: number | null;
  totalMinor: number | null;
  status: CompensationPreviewStatus;
  approvedMinutes: number;
  eligibleSessionCount: number;
  warnings: string[];
  agreements: CompensationPreviewAgreement[];
  fixedSegments: CompensationPreviewFixedSegment[];
  hourlySegments: CompensationPreviewHourlySegment[];
  trainingUnits: CompensationPreviewTrainingUnit[];
  usedRecords: CompensationPreviewUsedRecord[];
  daysInMonth: number;
  uncoveredDays: string[];
};

export type CompensationPreviewCurrencyTotal = {
  currency: string;
  totalMinor: number;
};

export type CompensationPreviewSummary = {
  coachCount: number;
  calculatedCount: number;
  reviewCount: number;
  totalsByCurrency: CompensationPreviewCurrencyTotal[];
  approvedMinutes: number;
  eligibleSessionCount: number;
};

export type CompensationPreviewOverview = {
  filters: CompensationPreviewFilters;
  summary: CompensationPreviewSummary;
  coaches: CoachCompensationPreview[];
  coachTotal: number;
  pageCount: number;
  daysInMonth: number;
};

export type CompensationPreviewDetail = {
  filters: CompensationPreviewFilters;
  preview: CoachCompensationPreview;
  records: CompensationPreviewUsedRecord[];
  recordTotal: number;
  sessions: CompensationPreviewTrainingUnit[];
  sessionTotal: number;
  pageCount: number;
};

const REVIEW_STATUSES: CompensationPreviewStatus[] = [
  "no_agreement",
  "missing_agreement_coverage",
  "configuration_conflict",
  "review_required",
];

export function isCompensationPreviewStatus(
  value: string
): value is CompensationPreviewStatus {
  return (COMPENSATION_PREVIEW_STATUSES as readonly string[]).includes(value);
}

export function previewStatusLabel(status: CompensationPreviewStatus) {
  if (status === "calculated") return "Calculated";
  if (status === "no_agreement") return "No agreement";
  if (status === "no_eligible_approved_work") return "No eligible approved work";
  if (status === "missing_agreement_coverage") return "Missing agreement coverage";
  if (status === "configuration_conflict") return "Configuration conflict";
  return "Review required";
}

export function daysInCalendarMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function calendarDatesInMonth(year: number, month: number) {
  const days = daysInCalendarMonth(year, month);
  const dates: string[] = [];
  for (let day = 1; day <= days; day += 1) {
    dates.push(
      `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    );
  }
  return dates;
}

export function roundHalfAwayFromZero(numerator: bigint, denominator: bigint) {
  if (denominator === BigInt(0)) {
    throw new Error("Denominator must be a non-zero integer.");
  }
  const negative = numerator < BigInt(0) !== denominator < BigInt(0);
  const absNum = numerator < BigInt(0) ? -numerator : numerator;
  const absDen = denominator < BigInt(0) ? -denominator : denominator;
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const rounded = remainder * BigInt(2) >= absDen ? quotient + BigInt(1) : quotient;
  return negative ? -rounded : rounded;
}

export function safeMinorFromBigint(value: bigint) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    return null;
  }
  return Number(value);
}

export function parseCompensationPreviewFilters(
  input: {
    year?: string;
    month?: string;
    coach?: string;
    status?: string;
    page?: string;
  },
  timeZone: string,
  now: Date = new Date()
): CompensationPreviewFilters {
  const current = currentMonthInTimeZone(timeZone, now);
  const year = parseBoundedInt(input.year, 2000, 2100) ?? current.year;
  const month = parseBoundedInt(input.month, 1, 12) ?? current.month;
  const coach = input.coach?.trim() ?? "";
  const statusRaw = input.status?.trim() ?? "all";
  const page = parseBoundedInt(input.page, 1, 10000) ?? 1;

  return {
    year,
    month,
    coachId: coach && coach !== "all" ? coach : null,
    status:
      statusRaw === "all" || isCompensationPreviewStatus(statusRaw)
        ? statusRaw
        : "all",
    page,
  };
}

export function compensationPreviewHref(filters: CompensationPreviewFilters) {
  const params = new URLSearchParams();
  params.set("year", String(filters.year));
  params.set("month", String(filters.month));
  params.set("coach", filters.coachId ?? "all");
  params.set("status", filters.status);
  if (filters.page > 1) {
    params.set("page", String(filters.page));
  }
  return `/dashboard/coaches/compensation/monthly?${params.toString()}`;
}

export function compensationPreviewDetailHref(
  coachId: string,
  filters: CompensationPreviewFilters,
  detailPage = 1
) {
  const params = new URLSearchParams();
  params.set("year", String(filters.year));
  params.set("month", String(filters.month));
  params.set("coach", filters.coachId ?? "all");
  params.set("status", filters.status);
  if (filters.page > 1) {
    params.set("page", String(filters.page));
  }
  if (detailPage > 1) {
    params.set("detailPage", String(detailPage));
  }
  return `/dashboard/coaches/compensation/monthly/${coachId}?${params.toString()}`;
}

export function parseCompensationPreviewDetailPage(value: string | undefined) {
  if (!value || !/^\d+$/.test(value.trim())) {
    return 1;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10000) {
    return 1;
  }
  return parsed;
}

function parseBoundedInt(value: string | undefined, min: number, max: number) {
  if (!value || !/^\d+$/.test(value.trim())) {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return parsed;
}

function compareText(left: string, right: string) {
  return left.localeCompare(right, "en", { sensitivity: "base" });
}

function isIsoDate(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function agreementCoversDate(
  agreement: CompensationPreviewAgreement,
  date: string
) {
  if (agreement.voidedAt) {
    return false;
  }
  if (!isIsoDate(agreement.effectiveStart) || agreement.effectiveStart > date) {
    return false;
  }
  if (agreement.effectiveEnd && agreement.effectiveEnd < date) {
    return false;
  }
  return true;
}

function liveAgreementsOnDate(
  agreements: CompensationPreviewAgreement[],
  date: string
) {
  return agreements.filter((agreement) => agreementCoversDate(agreement, date));
}

function enabledComponents(agreement: CompensationPreviewAgreement) {
  const monthly = agreement.monthlyAmountMinor !== null;
  const hourly = agreement.hourlyRateMinor !== null;
  const perTraining = agreement.perTrainingRateMinor !== null;
  return { monthly, hourly, perTraining };
}

function agreementIsWellFormed(agreement: CompensationPreviewAgreement) {
  if (!isCompensationModel(agreement.model)) {
    return false;
  }
  if (!/^[A-Z]{3}$/.test(agreement.currency)) {
    return false;
  }
  const components = enabledComponents(agreement);
  const enabledCount = [components.monthly, components.hourly, components.perTraining].filter(
    Boolean
  ).length;
  if (agreement.model === "fixed_monthly") {
    return components.monthly && !components.hourly && !components.perTraining;
  }
  if (agreement.model === "hourly") {
    return components.hourly && !components.monthly && !components.perTraining;
  }
  if (agreement.model === "per_training") {
    return components.perTraining && !components.monthly && !components.hourly;
  }
  return enabledCount >= 2;
}

function positiveSafeMinor(value: number | null) {
  return value !== null && Number.isSafeInteger(value) && value > 0;
}

function closedMinutes(record: CompensationPreviewWorkRecord) {
  if (record.durationMinutes === null || !Number.isFinite(record.durationMinutes)) {
    return null;
  }
  if (record.durationMinutes < 0) {
    return null;
  }
  return Math.trunc(record.durationMinutes);
}

function sessionIsCancelled(session: CompensationPreviewSession | undefined) {
  if (!session) {
    return null;
  }
  if (session.cancelledAt) {
    return true;
  }
  if (!session.status) {
    return null;
  }
  if (session.status === "cancelled") {
    return true;
  }
  if (session.status === "scheduled") {
    return false;
  }
  return null;
}

function addWarning(warnings: string[], message: string) {
  if (!warnings.includes(message)) {
    warnings.push(message);
  }
}

function pickStatus(flags: {
  conflict: boolean;
  review: boolean;
  missingCoverage: boolean;
  noAgreement: boolean;
  noEligibleWork: boolean;
}): CompensationPreviewStatus {
  if (flags.conflict) return "configuration_conflict";
  if (flags.review) return "review_required";
  if (flags.missingCoverage) return "missing_agreement_coverage";
  if (flags.noAgreement) return "no_agreement";
  if (flags.noEligibleWork) return "no_eligible_approved_work";
  return "calculated";
}

function emptyPreview(
  coach: CompensationPreviewCoach,
  daysInMonth: number,
  status: CompensationPreviewStatus,
  warnings: string[]
): CoachCompensationPreview {
  return {
    coachId: coach.id,
    coachName: coach.name,
    model: null,
    modelLabel: "—",
    currency: null,
    fixedMinor: null,
    hourlyMinor: null,
    perTrainingMinor: null,
    totalMinor: null,
    status,
    approvedMinutes: 0,
    eligibleSessionCount: 0,
    warnings,
    agreements: [],
    fixedSegments: [],
    hourlySegments: [],
    trainingUnits: [],
    usedRecords: [],
    daysInMonth,
    uncoveredDays: [],
  };
}

export function calculateCoachCompensationPreview(input: {
  clubId: string;
  year: number;
  month: number;
  coach: CompensationPreviewCoach;
  agreements: CompensationPreviewAgreement[];
  records: CompensationPreviewWorkRecord[];
  sessions: CompensationPreviewSession[];
}): CoachCompensationPreview {
  const days = calendarDatesInMonth(input.year, input.month);
  const daysInMonth = days.length;
  const bounds = monthDateBounds(input.year, input.month);
  const warnings: string[] = [];
  let conflict = false;
  let review = false;
  let missingCoverage = false;

  if (input.coach.clubId !== input.clubId) {
    return emptyPreview(input.coach, daysInMonth, "review_required", [
      "Coach does not belong to this club.",
    ]);
  }

  const agreements = input.agreements
    .filter(
      (agreement) =>
        agreement.clubId === input.clubId && agreement.coachId === input.coach.id
    )
    .slice()
    .sort((left, right) => {
      const byStart = left.effectiveStart.localeCompare(right.effectiveStart);
      return byStart !== 0 ? byStart : left.id.localeCompare(right.id);
    });

  const sessionsById = new Map<string, CompensationPreviewSession>();
  for (const session of input.sessions) {
    if (session.clubId !== input.clubId) {
      continue;
    }
    sessionsById.set(session.id, session);
  }

  const seenRecordIds = new Set<string>();
  const monthRecords: CompensationPreviewWorkRecord[] = [];
  for (const record of input.records) {
    if (record.clubId !== input.clubId || record.coachId !== input.coach.id) {
      continue;
    }
    if (seenRecordIds.has(record.id)) {
      continue;
    }
    seenRecordIds.add(record.id);
    const date = reportingDate(record);
    if (!isIsoDate(date) || date < bounds.start || date >= bounds.endExclusive) {
      continue;
    }
    monthRecords.push(record);
  }

  const overlappingDates: string[] = [];
  const uncoveredDays: string[] = [];
  const coverageByDate = new Map<string, CompensationPreviewAgreement | null>();
  const usedAgreementIds = new Set<string>();

  for (const date of days) {
    const covering = liveAgreementsOnDate(agreements, date);
    if (covering.length > 1) {
      overlappingDates.push(date);
      coverageByDate.set(date, null);
      conflict = true;
      continue;
    }
    if (covering.length === 0) {
      uncoveredDays.push(date);
      coverageByDate.set(date, null);
      continue;
    }
    const agreement = covering[0];
    coverageByDate.set(date, agreement);
    usedAgreementIds.add(agreement.id);
  }

  if (overlappingDates.length > 0) {
    addWarning(
      warnings,
      "Overlapping compensation agreements were found. No agreement was selected for the overlapping dates."
    );
  }

  const monthAgreements = agreements.filter((agreement) =>
    usedAgreementIds.has(agreement.id)
  );
  const liveMonthAgreements = agreements.filter(
    (agreement) =>
      !agreement.voidedAt &&
      agreement.effectiveStart < bounds.endExclusive &&
      (!agreement.effectiveEnd || agreement.effectiveEnd >= bounds.start)
  );

  if (liveMonthAgreements.length === 0 && overlappingDates.length === 0) {
    return emptyPreview(input.coach, daysInMonth, "no_agreement", [
      "No compensation agreement covers this month.",
    ]);
  }

  for (const agreement of monthAgreements) {
    if (!agreementIsWellFormed(agreement)) {
      conflict = true;
      addWarning(
        warnings,
        "An applicable agreement has an incomplete or invalid compensation model."
      );
    }
    const amounts = [
      agreement.monthlyAmountMinor,
      agreement.hourlyRateMinor,
      agreement.perTrainingRateMinor,
    ];
    if (amounts.some((amount) => amount !== null && !positiveSafeMinor(amount))) {
      conflict = true;
      addWarning(
        warnings,
        "An applicable agreement has an invalid monetary amount."
      );
    }
  }

  const currencies = Array.from(
    new Set(monthAgreements.map((agreement) => agreement.currency))
  );
  if (currencies.length > 1) {
    conflict = true;
    addWarning(
      warnings,
      "Applicable agreements use different currencies. Amounts were not combined."
    );
  }

  const needsFixed = monthAgreements.some(
    (agreement) => enabledComponents(agreement).monthly
  );
  const needsHourly = monthAgreements.some(
    (agreement) => enabledComponents(agreement).hourly
  );
  const needsTraining = monthAgreements.some(
    (agreement) => enabledComponents(agreement).perTraining
  );

  if (needsFixed && uncoveredDays.length > 0 && overlappingDates.length === 0) {
    missingCoverage = true;
    addWarning(
      warnings,
      "Some calendar days in this month have no compensation agreement. Uncovered days are not paid."
    );
  }

  const fixedSegments: CompensationPreviewFixedSegment[] = [];
  if (needsFixed && !conflict) {
    let index = 0;
    while (index < days.length) {
      const agreement = coverageByDate.get(days[index]) ?? null;
      if (!agreement || !enabledComponents(agreement).monthly) {
        index += 1;
        continue;
      }
      let end = index;
      while (
        end + 1 < days.length &&
        coverageByDate.get(days[end + 1])?.id === agreement.id
      ) {
        end += 1;
      }
      const coveredDays = end - index + 1;
      const monthlyAmountMinor = agreement.monthlyAmountMinor ?? 0;
      const numerator = BigInt(monthlyAmountMinor) * BigInt(coveredDays);
      const rounded = roundHalfAwayFromZero(numerator, BigInt(daysInMonth));
      const amountMinor = safeMinorFromBigint(rounded);
      if (amountMinor === null) {
        conflict = true;
        addWarning(warnings, "A fixed monthly amount exceeded the safe integer range.");
      } else {
        fixedSegments.push({
          agreementId: agreement.id,
          currency: agreement.currency,
          effectiveStart: agreement.effectiveStart,
          effectiveEnd: agreement.effectiveEnd,
          segmentStart: days[index],
          segmentEnd: days[end],
          coveredDays,
          daysInMonth,
          monthlyAmountMinor,
          unroundedNumerator: `${numerator.toString()}/${daysInMonth}`,
          amountMinor,
        });
      }
      index = end + 1;
    }
  }

  const approvedRecords = monthRecords.filter((record) => record.status === "approved");
  const approvedBySession = new Map<string, CompensationPreviewWorkRecord[]>();
  for (const record of approvedRecords) {
    if (!record.trainingSessionId) {
      continue;
    }
    const list = approvedBySession.get(record.trainingSessionId) ?? [];
    list.push(record);
    list.sort((left, right) => left.id.localeCompare(right.id));
    approvedBySession.set(record.trainingSessionId, list);
  }
  for (const [sessionId, records] of Array.from(approvedBySession.entries())) {
    if (records.length > 1) {
      review = true;
      addWarning(
        warnings,
        `Training session ${sessionId} has more than one Approved work record for this coach.`
      );
    }
  }

  const hourlyBuckets = new Map<
    string,
    {
      agreement: CompensationPreviewAgreement;
      minutes: number;
      recordIds: string[];
    }
  >();
  const usedRecords: CompensationPreviewUsedRecord[] = [];
  const trainingUnits: CompensationPreviewTrainingUnit[] = [];
  const countedSessions = new Set<string>();
  let approvedMinutes = 0;

  const orderedRecords = approvedRecords.slice().sort((left, right) => {
    const byDate = reportingDate(left).localeCompare(reportingDate(right));
    return byDate !== 0 ? byDate : left.id.localeCompare(right.id);
  });

  for (const record of orderedRecords) {
    const minutes = closedMinutes(record);
    if (minutes === null || minutes === 0) {
      review = true;
      addWarning(
        warnings,
        "An Approved work record is missing a usable duration and was excluded."
      );
      continue;
    }

    if (
      record.trainingSessionId &&
      (approvedBySession.get(record.trainingSessionId)?.length ?? 0) > 1 &&
      approvedBySession.get(record.trainingSessionId)?.[0]?.id !== record.id
    ) {
      continue;
    }

    const date = reportingDate(record);
    const covering = liveAgreementsOnDate(agreements, date);
    if (covering.length > 1) {
      conflict = true;
      addWarning(
        warnings,
        "An Approved work record falls on a date with overlapping agreements."
      );
      continue;
    }
    const agreement = covering[0] ?? null;
    if (!agreement) {
      if (needsHourly || needsTraining || liveMonthAgreements.length > 0) {
        missingCoverage = true;
        addWarning(
          warnings,
          "An Approved work record has no compensation agreement on its reporting date."
        );
      }
      usedRecords.push({
        id: record.id,
        reportingDate: date,
        durationMinutes: minutes,
        workType: record.workType,
        trainingSessionId: record.trainingSessionId,
        sessionLabel: record.sessionLabel,
        agreementId: null,
        hourlyRateMinor: null,
        usedForHourly: false,
        usedForTraining: false,
      });
      continue;
    }

    const components = enabledComponents(agreement);
    let usedForHourly = false;
    let usedForTraining = false;

    if (components.hourly && positiveSafeMinor(agreement.hourlyRateMinor)) {
      const key = `${agreement.id}:${agreement.hourlyRateMinor}`;
      const bucket = hourlyBuckets.get(key) ?? {
        agreement,
        minutes: 0,
        recordIds: [],
      };
      bucket.minutes += minutes;
      bucket.recordIds.push(record.id);
      hourlyBuckets.set(key, bucket);
      usedForHourly = true;
    }

    if (components.perTraining) {
      const isTraining =
        record.workType === "TRAINING" || Boolean(record.trainingSessionId);
      if (!isTraining) {
        // OTHER approved work can contribute hourly minutes, but it is not a training unit.
      } else if (!record.trainingSessionId) {
        review = true;
        addWarning(
          warnings,
          "An Approved training record is missing its training session and was not counted."
        );
      } else if (countedSessions.has(record.trainingSessionId)) {
        // Same coach/session already counted.
      } else {
        const session = sessionsById.get(record.trainingSessionId);
        const cancelled = sessionIsCancelled(session);
        if (!session || cancelled === null) {
          review = true;
          addWarning(
            warnings,
            "Training eligibility could not be determined for an Approved session."
          );
        } else if (cancelled) {
          addWarning(
            warnings,
            "Cancelled training sessions were excluded from per-training compensation."
          );
        } else if (!positiveSafeMinor(agreement.perTrainingRateMinor)) {
          conflict = true;
        } else {
          countedSessions.add(record.trainingSessionId);
          trainingUnits.push({
            sessionId: record.trainingSessionId,
            agreementId: agreement.id,
            currency: agreement.currency,
            rateMinor: agreement.perTrainingRateMinor ?? 0,
            reportingDate: date,
            recordId: record.id,
            sessionLabel: record.sessionLabel ?? session.label,
          });
          usedForTraining = true;
        }
      }
    }

    usedRecords.push({
      id: record.id,
      reportingDate: date,
      durationMinutes: minutes,
      workType: record.workType,
      trainingSessionId: record.trainingSessionId,
      sessionLabel: record.sessionLabel,
      agreementId: agreement.id,
      hourlyRateMinor: usedForHourly ? agreement.hourlyRateMinor : null,
      usedForHourly,
      usedForTraining,
    });
    approvedMinutes += minutes;
  }

  const hourlySegments: CompensationPreviewHourlySegment[] = [];
  if (!conflict) {
    for (const bucket of Array.from(hourlyBuckets.values())) {
      const rateMinor = bucket.agreement.hourlyRateMinor ?? 0;
      const numerator = BigInt(bucket.minutes) * BigInt(rateMinor);
      const rounded = roundHalfAwayFromZero(numerator, BigInt(60));
      const amountMinor = safeMinorFromBigint(rounded);
      if (amountMinor === null) {
        conflict = true;
        addWarning(warnings, "An hourly amount exceeded the safe integer range.");
        continue;
      }
      hourlySegments.push({
        agreementId: bucket.agreement.id,
        currency: bucket.agreement.currency,
        rateMinor,
        approvedMinutes: bucket.minutes,
        recordIds: bucket.recordIds,
        unroundedNumerator: `${numerator.toString()}/60`,
        amountMinor,
      });
    }
  }

  const currency = currencies.length === 1 ? currencies[0] : null;
  let fixedMinor: number | null = needsFixed ? 0 : null;
  let hourlyMinor: number | null = needsHourly ? 0 : null;
  let perTrainingMinor: number | null = needsTraining ? 0 : null;
  let totalMinor: number | null = null;

  if (!conflict && currency) {
    if (needsFixed) {
      fixedMinor = fixedSegments.reduce((sum, segment) => sum + segment.amountMinor, 0);
    }
    if (needsHourly) {
      hourlyMinor = hourlySegments.reduce((sum, segment) => sum + segment.amountMinor, 0);
    }
    if (needsTraining) {
      const trainingNumerator = trainingUnits.reduce(
        (sum, unit) => sum + BigInt(unit.rateMinor),
        BigInt(0)
      );
      perTrainingMinor = safeMinorFromBigint(trainingNumerator);
      if (perTrainingMinor === null) {
        conflict = true;
        addWarning(
          warnings,
          "A per-training amount exceeded the safe integer range."
        );
      }
    }
    if (!conflict) {
      const total =
        BigInt(fixedMinor ?? 0) +
        BigInt(hourlyMinor ?? 0) +
        BigInt(perTrainingMinor ?? 0);
      totalMinor = safeMinorFromBigint(total);
      if (totalMinor === null) {
        conflict = true;
        totalMinor = null;
        addWarning(warnings, "The preview total exceeded the safe integer range.");
      }
    }
  }

  if (conflict) {
    fixedMinor = needsFixed ? fixedMinor : null;
    hourlyMinor = needsHourly ? hourlyMinor : null;
    perTrainingMinor = needsTraining ? perTrainingMinor : null;
    totalMinor = null;
  }

  const noEligibleWork =
    !needsFixed &&
    (needsHourly || needsTraining) &&
    approvedRecords.length === 0 &&
    !missingCoverage;

  const models = Array.from(new Set(monthAgreements.map((agreement) => agreement.model)));
  const model = models.length === 1 ? models[0] : models.length > 1 ? "combined" : null;

  const status = pickStatus({
    conflict,
    review,
    missingCoverage,
    noAgreement: false,
    noEligibleWork,
  });

  return {
    coachId: input.coach.id,
    coachName: input.coach.name,
    model,
    modelLabel: model ? (models.length > 1 ? "Multiple models" : modelLabel(model)) : "—",
    currency,
    fixedMinor: conflict && currencies.length > 1 ? null : fixedMinor,
    hourlyMinor: conflict && currencies.length > 1 ? null : hourlyMinor,
    perTrainingMinor: conflict && currencies.length > 1 ? null : perTrainingMinor,
    totalMinor,
    status,
    approvedMinutes,
    eligibleSessionCount: trainingUnits.length,
    warnings,
    agreements: monthAgreements,
    fixedSegments,
    hourlySegments,
    trainingUnits,
    usedRecords,
    daysInMonth,
    uncoveredDays,
  };
}

export function calculateMonthlyCompensationPreview(input: {
  clubId: string;
  coaches: CompensationPreviewCoach[];
  agreements: CompensationPreviewAgreement[];
  records: CompensationPreviewWorkRecord[];
  sessions: CompensationPreviewSession[];
  filters: CompensationPreviewFilters;
}): CompensationPreviewOverview {
  const coaches = input.coaches
    .filter((coach) => coach.clubId === input.clubId)
    .filter((coach) => !input.filters.coachId || coach.id === input.filters.coachId)
    .slice()
    .sort((left, right) => {
      const byName = compareText(left.name, right.name);
      return byName !== 0 ? byName : left.id.localeCompare(right.id);
    });

  const previews = coaches.map((coach) =>
    calculateCoachCompensationPreview({
      clubId: input.clubId,
      year: input.filters.year,
      month: input.filters.month,
      coach,
      agreements: input.agreements,
      records: input.records,
      sessions: input.sessions,
    })
  );

  const filtered =
    input.filters.status === "all"
      ? previews
      : previews.filter((preview) => preview.status === input.filters.status);

  const totals = new Map<string, number>();
  let approvedMinutes = 0;
  let eligibleSessionCount = 0;
  let calculatedCount = 0;
  let reviewCount = 0;

  for (const preview of filtered) {
    approvedMinutes += preview.approvedMinutes;
    eligibleSessionCount += preview.eligibleSessionCount;
    if (preview.status === "calculated") {
      calculatedCount += 1;
    }
    if (REVIEW_STATUSES.includes(preview.status)) {
      reviewCount += 1;
    }
    if (preview.currency && preview.totalMinor !== null) {
      totals.set(
        preview.currency,
        (totals.get(preview.currency) ?? 0) + preview.totalMinor
      );
    }
  }

  const pageCount = Math.max(
    1,
    Math.ceil(filtered.length / COMPENSATION_PREVIEW_PAGE_SIZE)
  );
  const page = Math.min(input.filters.page, pageCount);
  const start = (page - 1) * COMPENSATION_PREVIEW_PAGE_SIZE;

  return {
    filters: { ...input.filters, page },
    summary: {
      coachCount: filtered.length,
      calculatedCount,
      reviewCount,
      totalsByCurrency: Array.from(totals.entries())
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([currency, totalMinor]) => ({ currency, totalMinor })),
      approvedMinutes,
      eligibleSessionCount,
    },
    coaches: filtered.slice(start, start + COMPENSATION_PREVIEW_PAGE_SIZE),
    coachTotal: filtered.length,
    pageCount,
    daysInMonth: daysInCalendarMonth(input.filters.year, input.filters.month),
  };
}

export function paginateCompensationPreviewDetail(
  preview: CoachCompensationPreview,
  filters: CompensationPreviewFilters
): CompensationPreviewDetail {
  const records = preview.usedRecords;
  const sessions = preview.trainingUnits;
  const detailCount = Math.max(records.length, sessions.length);
  const pageCount = Math.max(
    1,
    Math.ceil(detailCount / COMPENSATION_PREVIEW_DETAIL_PAGE_SIZE)
  );
  const page = Math.min(filters.page, pageCount);
  const start = (page - 1) * COMPENSATION_PREVIEW_DETAIL_PAGE_SIZE;
  return {
    filters: { ...filters, page },
    preview,
    records: records.slice(start, start + COMPENSATION_PREVIEW_DETAIL_PAGE_SIZE),
    recordTotal: records.length,
    sessions: sessions.slice(start, start + COMPENSATION_PREVIEW_DETAIL_PAGE_SIZE),
    sessionTotal: sessions.length,
    pageCount,
  };
}
