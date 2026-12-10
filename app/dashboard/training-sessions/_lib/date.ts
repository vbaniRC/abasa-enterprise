/**
 * Club-local calendar-date helpers for Croatia-first Training Sessions v1.
 * Avoid Date/UTC conversions that can shift the selected calendar day.
 */

import type { Weekday } from "@/app/dashboard/schedules/_lib/types";
import { isWeekday } from "@/app/dashboard/schedules/_lib/weekday";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse YYYY-MM-DD as a pure calendar date (no timezone conversion). */
export function parseIsoDateParts(
  value: string
): { year: number; month: number; day: number } | null {
  const match = ISO_DATE.exec(value.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  // Reject impossible calendar dates (e.g. 2026-02-31) via UTC noon reconstruction.
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/** ISO weekday Monday=1 … Sunday=7 matching Schedule.weekday. */
export function isoWeekdayFromDateString(value: string): Weekday | null {
  const parts = parseIsoDateParts(value);
  if (!parts) {
    return null;
  }

  const probe = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0)
  );
  const jsDay = probe.getUTCDay(); // 0=Sunday … 6=Saturday
  const weekday = jsDay === 0 ? 7 : jsDay;

  return isWeekday(weekday) ? weekday : null;
}

export function formatIsoDateDisplay(value: string): string {
  const parts = parseIsoDateParts(value);
  if (!parts) {
    return value;
  }

  return `${String(parts.day).padStart(2, "0")}.${String(parts.month).padStart(
    2,
    "0"
  )}.${parts.year}`;
}
