/**
 * C4b monthly work-hours aggregation.
 *
 * Canonical unit is minutes. Hours are derived only for presentation.
 * Reporting month uses the training session date when the record is linked
 * to a session. C4a `work_date` is the club-local date of timer start and can
 * fall on the next calendar day, so it is used only when no session date is
 * available.
 *
 * Draft records are open measurements and are excluded. C4a rejects a closed
 * duration of zero, so a permitted closed record has duration greater than
 * zero. A zero value, if present, contributes zero minutes and is not treated
 * as approved unless its status is approved.
 */

import {
  formatDurationMinutes,
  todayInTimeZone,
  type CoachWorkStatus,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";

export const MONTHLY_WORK_STATUSES = [
  "approved",
  "submitted",
  "rejected",
] as const;

export type MonthlyWorkStatus = (typeof MONTHLY_WORK_STATUSES)[number];

export type MonthlyStatusFilter = "all" | MonthlyWorkStatus;

export const MONTHLY_WORK_DETAIL_PAGE_SIZE = 50;

export type MonthlyWorkFilters = {
  year: number;
  month: number;
  coachId: string | null;
  status: MonthlyStatusFilter;
  page: number;
};

export type MonthlyWorkSourceRecord = {
  id: string;
  clubId: string;
  coachId: string;
  coachName: string;
  trainingSessionId: string | null;
  sessionLabel: string | null;
  groupName: string | null;
  sessionDate: string | null;
  workDate: string;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number | null;
  status: CoachWorkStatus | string;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
};

export type MonthlyCoachSummary = {
  coachId: string;
  coachName: string;
  approvedMinutes: number;
  submittedMinutes: number;
  rejectedMinutes: number;
  recordedMinutes: number;
  recordCount: number;
};

export type MonthlyWorkSummary = {
  approvedMinutes: number;
  submittedMinutes: number;
  rejectedMinutes: number;
  recordedMinutes: number;
  coachCount: number;
  recordCount: number;
};

export type MonthlyWorkOverview = {
  filters: MonthlyWorkFilters;
  summary: MonthlyWorkSummary;
  coaches: MonthlyCoachSummary[];
  details: MonthlyWorkSourceRecord[];
  detailTotal: number;
  pageCount: number;
};

export function isMonthlyWorkStatus(value: string): value is MonthlyWorkStatus {
  return (MONTHLY_WORK_STATUSES as readonly string[]).includes(value);
}

export function currentMonthInTimeZone(
  timeZone: string,
  now: Date = new Date()
): { year: number; month: number } {
  const today = todayInTimeZone(timeZone, now);
  return {
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)),
  };
}

export function parseMonthlyWorkFilters(
  input: {
    year?: string;
    month?: string;
    coach?: string;
    status?: string;
    page?: string;
  },
  timeZone: string,
  now: Date = new Date()
): MonthlyWorkFilters {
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
    status: statusRaw === "all" || isMonthlyWorkStatus(statusRaw) ? statusRaw : "all",
    page,
  };
}

export function monthDateBounds(year: number, month: number) {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const endExclusive = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;
  return { start, endExclusive };
}

export function reportingDate(record: Pick<MonthlyWorkSourceRecord, "sessionDate" | "workDate">) {
  const sessionDate = record.sessionDate?.trim() ?? "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) {
    return sessionDate;
  }
  return record.workDate;
}

export function formatMonthlyHours(minutes: number) {
  return formatDurationMinutes(minutes);
}

export function formatMonthlyDecimalHours(minutes: number) {
  return (minutes / 60).toFixed(2);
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

function closedMinutes(record: MonthlyWorkSourceRecord) {
  if (record.durationMinutes === null || !Number.isFinite(record.durationMinutes)) {
    return null;
  }
  if (record.durationMinutes < 0) {
    return null;
  }
  return Math.trunc(record.durationMinutes);
}

function matchesFilters(
  record: MonthlyWorkSourceRecord,
  clubId: string,
  filters: MonthlyWorkFilters
) {
  if (record.clubId !== clubId) {
    return false;
  }
  if (!isMonthlyWorkStatus(record.status)) {
    return false;
  }
  const minutes = closedMinutes(record);
  if (minutes === null) {
    return false;
  }
  const date = reportingDate(record);
  const bounds = monthDateBounds(filters.year, filters.month);
  if (date < bounds.start || date >= bounds.endExclusive) {
    return false;
  }
  if (filters.coachId && record.coachId !== filters.coachId) {
    return false;
  }
  if (filters.status !== "all" && record.status !== filters.status) {
    return false;
  }
  return true;
}

function compareText(left: string, right: string) {
  return left.localeCompare(right, "en", { sensitivity: "base" });
}

export function aggregateMonthlyWorkHours(
  records: MonthlyWorkSourceRecord[],
  clubId: string,
  filters: MonthlyWorkFilters
): MonthlyWorkOverview {
  const seen = new Set<string>();
  const matched: MonthlyWorkSourceRecord[] = [];

  for (const record of records) {
    if (seen.has(record.id)) {
      continue;
    }
    if (!matchesFilters(record, clubId, filters)) {
      continue;
    }
    seen.add(record.id);
    matched.push(record);
  }

  const summary: MonthlyWorkSummary = {
    approvedMinutes: 0,
    submittedMinutes: 0,
    rejectedMinutes: 0,
    recordedMinutes: 0,
    coachCount: 0,
    recordCount: matched.length,
  };

  const byCoach = new Map<string, MonthlyCoachSummary>();

  for (const record of matched) {
    const minutes = closedMinutes(record) ?? 0;
    if (record.status === "approved") {
      summary.approvedMinutes += minutes;
    } else if (record.status === "submitted") {
      summary.submittedMinutes += minutes;
    } else if (record.status === "rejected") {
      summary.rejectedMinutes += minutes;
    }
    summary.recordedMinutes += minutes;

    const existing = byCoach.get(record.coachId) ?? {
      coachId: record.coachId,
      coachName: record.coachName || "Coach",
      approvedMinutes: 0,
      submittedMinutes: 0,
      rejectedMinutes: 0,
      recordedMinutes: 0,
      recordCount: 0,
    };
    if (record.status === "approved") {
      existing.approvedMinutes += minutes;
    } else if (record.status === "submitted") {
      existing.submittedMinutes += minutes;
    } else if (record.status === "rejected") {
      existing.rejectedMinutes += minutes;
    }
    existing.recordedMinutes += minutes;
    existing.recordCount += 1;
    byCoach.set(record.coachId, existing);
  }

  const coaches = Array.from(byCoach.values()).sort((left, right) => {
    const byName = compareText(left.coachName, right.coachName);
    if (byName !== 0) {
      return byName;
    }
    return left.coachId.localeCompare(right.coachId);
  });
  summary.coachCount = coaches.length;

  const details = matched.slice().sort((left, right) => {
    const byDate = reportingDate(left).localeCompare(reportingDate(right));
    if (byDate !== 0) {
      return byDate;
    }
    const byCoachName = compareText(left.coachName, right.coachName);
    if (byCoachName !== 0) {
      return byCoachName;
    }
    const byStart = left.startedAt.localeCompare(right.startedAt);
    if (byStart !== 0) {
      return byStart;
    }
    return left.id.localeCompare(right.id);
  });

  const pageCount = Math.max(
    1,
    Math.ceil(details.length / MONTHLY_WORK_DETAIL_PAGE_SIZE)
  );
  const page = Math.min(filters.page, pageCount);
  const start = (page - 1) * MONTHLY_WORK_DETAIL_PAGE_SIZE;

  return {
    filters: { ...filters, page },
    summary,
    coaches,
    details: details.slice(start, start + MONTHLY_WORK_DETAIL_PAGE_SIZE),
    detailTotal: details.length,
    pageCount,
  };
}

export function monthlyWorkHoursHref(filters: MonthlyWorkFilters) {
  const params = new URLSearchParams();
  params.set("year", String(filters.year));
  params.set("month", String(filters.month));
  params.set("coach", filters.coachId ?? "all");
  params.set("status", filters.status);
  if (filters.page > 1) {
    params.set("page", String(filters.page));
  }
  return `/dashboard/coaches/work-hours/monthly?${params.toString()}`;
}
