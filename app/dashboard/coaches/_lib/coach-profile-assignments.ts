/**
 * Read-only Coach Profile assignment labels.
 * Session assignment stays keyed by the explicit login profile_id.
 * Names and emails are never used to infer a coach assignment.
 */

import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";

export const COACH_PROFILE_ASSIGNMENT_LIMIT = 12;

export type CoachProfileScheduleSource = {
  id: string;
  clubId: string;
  coachId: string | null;
  groupName: string | null;
  locationName: string | null;
  weekday: number;
  startTime: string;
  endTime: string;
  active: boolean;
};

export type CoachProfileSessionSource = {
  id: string;
  clubId: string;
  groupName: string | null;
  locationName: string | null;
  sessionDate: string;
  startTime: string;
  endTime: string;
  status: string;
  revokedAt: string | null;
};

export type CoachProfileAssignmentItem = {
  id: string;
  name: string;
  scheduleLabel: string;
  statusLabel: string;
  href: string;
};

export function scheduleAssignmentStatusLabel(active: boolean): "Active" | "Inactive" {
  return active ? "Active" : "Inactive";
}

export function sessionAssignmentStatusLabel(status: string): string {
  if (status === "scheduled") {
    return "Scheduled";
  }
  if (status === "cancelled") {
    return "Cancelled";
  }
  return status.trim() || "Unknown";
}

export function mapCoachScheduleAssignments(
  rows: CoachProfileScheduleSource[],
  clubId: string,
  coachId: string
): CoachProfileAssignmentItem[] {
  return rows
    .filter(
      (row) =>
        row.clubId === clubId &&
        row.coachId === coachId &&
        row.active
    )
    .slice()
    .sort((left, right) => {
      if (left.weekday !== right.weekday) {
        return left.weekday - right.weekday;
      }
      return left.startTime.localeCompare(right.startTime);
    })
    .slice(0, COACH_PROFILE_ASSIGNMENT_LIMIT)
    .map((row) => ({
      id: row.id,
      name: row.groupName?.trim() || "Schedule slot",
      scheduleLabel: [
        weekdayLabel(row.weekday),
        formatScheduleTimeRange(row.startTime, row.endTime),
        row.locationName?.trim() || null,
      ]
        .filter(Boolean)
        .join(" · "),
      statusLabel: scheduleAssignmentStatusLabel(row.active),
      href: `/dashboard/schedules/${row.id}`,
    }));
}

export function mapCoachSessionAssignments(
  rows: CoachProfileSessionSource[],
  clubId: string,
  today: string
): CoachProfileAssignmentItem[] {
  return rows
    .filter(
      (row) =>
        row.clubId === clubId &&
        row.revokedAt == null &&
        row.status === "scheduled" &&
        row.sessionDate >= today
    )
    .slice()
    .sort((left, right) => {
      const dateCompare = left.sessionDate.localeCompare(right.sessionDate);
      if (dateCompare !== 0) {
        return dateCompare;
      }
      return left.startTime.localeCompare(right.startTime);
    })
    .slice(0, COACH_PROFILE_ASSIGNMENT_LIMIT)
    .map((row) => ({
      id: row.id,
      name: row.groupName?.trim() || "Training session",
      scheduleLabel: [
        formatIsoDateDisplay(row.sessionDate),
        formatScheduleTimeRange(row.startTime, row.endTime),
        row.locationName?.trim() || null,
      ]
        .filter(Boolean)
        .join(" · "),
      statusLabel: sessionAssignmentStatusLabel(row.status),
      href: `/dashboard/training-sessions/${row.id}`,
    }));
}
