"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import Link from "next/link";

import { ModuleCard, ModuleEmpty, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  addIsoDays,
  availabilityStatusLabel,
  formatClubDateTime,
  neutralUnavailabilityLabel,
  scheduleForDate,
  type CoachAvailabilityStatus,
} from "@/app/dashboard/coaches/_lib/coach-availability";
import { coachAvailabilityMessages } from "@/app/dashboard/coaches/_lib/coach-availability-i18n";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type OverviewRow = {
  coach_id: string;
  coach_name: string;
  status: CoachAvailabilityStatus;
  schedules: Array<{
    effective_start: string;
    effective_end: string | null;
    superseded_at: string | null;
    intervals: Array<{ weekday: number; start_time: string; end_time: string }>;
  }>;
  unavailability: Array<{
    id: string;
    category: string;
    starts_at: string;
    ends_at: string;
    full_day?: boolean;
    cancelled_at: string | null;
  }>;
  sessions: Array<{
    id: string;
    session_date: string;
    start_time: string;
    end_time: string;
    evaluation?: { status?: string; reasons?: Array<{ label?: string }> };
  }>;
  substitutions: Array<{ id: string; session_id: string }>;
};

function pageHref(
  filters: { coachId: string; date: string; week: string; status: string },
  page: number
) {
  const params = new URLSearchParams();
  if (filters.coachId) params.set("coach", filters.coachId);
  if (filters.date) params.set("date", filters.date);
  if (filters.week) params.set("week", filters.week);
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  params.set("page", String(page));
  return `/dashboard/coaches/availability?${params.toString()}`;
}


export function CoachAvailabilityOverview({
  timezone,
  weekStart,
  weekEnd,
  rows,
  coaches,
  filters,
  page,
  total,
  pageSize,
}: {
  timezone: string;
  weekStart: string;
  weekEnd: string;
  rows: OverviewRow[];
  coaches: Array<{ id: string; name: string }>;
  filters: { coachId: string; date: string; week: string; status: string };
  page: number;
  total: number;
  pageSize: number;
}) {
  const staff = useCoachTerminology();
  const copy = coachAvailabilityMessages("en", staff.key);
  const pageCount = Math.max(Math.ceil(total / pageSize), 1);

  return (
    <div className="space-y-6">
      <ModuleCard title={copy.week}>
        <form className="grid gap-4 md:grid-cols-4" method="get">
          <label className={ui.label}>
            {copy.coach}
            <select className={ui.input} name="coach" defaultValue={filters.coachId}>
              <option value="">{copy.all}</option>
              {coaches.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.name}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            {copy.date}
            <input className={ui.input} type="date" name="date" defaultValue={filters.date} />
          </label>
          <label className={ui.label}>
            {copy.week}
            <input className={ui.input} type="date" name="week" defaultValue={filters.week || weekStart} />
          </label>
          <label className={ui.label}>
            {copy.status}
            <select className={ui.input} name="status" defaultValue={filters.status || "all"}>
              <option value="all">{copy.all}</option>
              <option value="available">{copy.available}</option>
              <option value="unavailable">{copy.unavailable}</option>
              <option value="not_configured">{copy.notConfigured}</option>
              <option value="conflict">{copy.conflict}</option>
            </select>
          </label>
          <div className="md:col-span-4">
            <button className={ui.btnPrimary} type="submit">
              {copy.week}
            </button>
          </div>
        </form>
        <p className="mt-4 text-sm text-content-muted">
          {copy.timezone}: {timezone}. {weekStart} – {weekEnd}
        </p>
      </ModuleCard>

      {rows.length === 0 ? (
        <ModuleEmpty title={copy.title} message={copy.empty} />
      ) : (
        rows.map((row) => {
          const conflicts = row.sessions.filter(
            (session) => session.evaluation?.status === "conflict"
          );
          return (
            <ModuleCard key={row.coach_id} title={row.coach_name}>
              <p className="text-sm font-medium text-heading">
                {availabilityStatusLabel(row.status)}
              </p>
              <div className="mt-4 overflow-x-auto">
                <table className={ui.table}>
                  <thead className={ui.thead}>
                    <tr>
                      {WEEKDAYS.map((day) => (
                        <th key={day} className={ui.th}>
                          {day}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className={ui.tr}>
                      {WEEKDAYS.map((day, index) => {
                        const date = addIsoDays(weekStart, index);
                        const schedule = scheduleForDate(row.schedules, date);
                        const intervals =
                          schedule?.intervals.filter((interval) => interval.weekday === index + 1) ??
                          [];
                        return (
                          <td key={day} className={ui.td}>
                            {!schedule
                              ? copy.notConfigured
                              : intervals.length === 0
                                ? copy.unavailableDay
                                : intervals
                                    .map(
                                      (interval) =>
                                        `${interval.start_time.slice(0, 5)}–${interval.end_time.slice(0, 5)}`
                                    )
                                    .join(", ")}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div>
                  <p className="text-sm font-semibold text-heading">{copy.unavailability}</p>
                  {row.unavailability.filter((item) => !item.cancelled_at).length === 0 ? (
                    <p className="text-sm text-content-muted">{copy.available}</p>
                  ) : (
                    <ul className="mt-2 space-y-1 text-sm text-content-muted">
                      {row.unavailability
                        .filter((item) => !item.cancelled_at)
                        .map((item) => (
                          <li key={item.id}>
                            {neutralUnavailabilityLabel(item.category)} · {formatClubDateTime(item.starts_at, timezone, { fullDay: item.full_day })} – {formatClubDateTime(item.ends_at, timezone, { fullDay: item.full_day, end: true })}
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-heading">{copy.sessions}</p>
                  {row.sessions.length === 0 ? (
                    <p className="text-sm text-content-muted">{copy.empty}</p>
                  ) : (
                    <ul className="mt-2 space-y-1 text-sm text-content-muted">
                      {row.sessions.map((session) => (
                        <li key={session.id}>
                          {session.session_date} {session.start_time.slice(0, 5)}–{session.end_time.slice(0, 5)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
              <p className="mt-4 text-sm text-content-muted">
                {copy.substitutions}: {row.substitutions.length}
              </p>
              {conflicts.length > 0 ? (
                <div className="mt-3">
                  <p className="text-sm font-semibold text-heading">{copy.conflicts}</p>
                  <ul className="mt-2 space-y-1 text-sm text-content-muted">
                    {conflicts.map((session) => (
                      <li key={session.id}>
                        {session.session_date}:{" "}
                        {(session.evaluation?.reasons ?? [])
                          .map((reason) => reason.label)
                          .filter(Boolean)
                          .join("; ")}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <p className="mt-4">
                <Link className={ui.link} href={`/dashboard/coaches/${row.coach_id}`}>
                  {row.coach_name}
                </Link>
              </p>
            </ModuleCard>
          );
        })
      )}

      <div className="flex gap-3">
        {page > 1 ? (
          <Link className={ui.btnSecondary} href={pageHref(filters, page - 1)}>
            {copy.previous}
          </Link>
        ) : null}
        {page < pageCount ? (
          <Link className={ui.btnSecondary} href={pageHref(filters, page + 1)}>
            {copy.next}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
