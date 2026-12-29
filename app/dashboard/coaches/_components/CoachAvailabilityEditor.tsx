"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import { useRef, useState, useTransition } from "react";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  cancelCoachUnavailabilityAction,
  createCoachUnavailabilityAction,
  saveCoachWeeklyAvailabilityAction,
} from "@/app/dashboard/coaches/_lib/coach-availability-actions";
import {
  clubLocalDate,
  formatClubDateTime,
  scheduleForDate,
} from "@/app/dashboard/coaches/_lib/coach-availability";
import { coachAvailabilityMessages } from "@/app/dashboard/coaches/_lib/coach-availability-i18n";

const WEEKDAYS = [
  { id: 1, label: "Monday" },
  { id: 2, label: "Tuesday" },
  { id: 3, label: "Wednesday" },
  { id: 4, label: "Thursday" },
  { id: 5, label: "Friday" },
  { id: 6, label: "Saturday" },
  { id: 7, label: "Sunday" },
];

type IntervalDraft = { weekday: number; start_time: string; end_time: string };

type ScheduleDraft = {
  effective_start: string;
  effective_end: string | null;
  superseded_at: string | null;
  intervals: Array<{ weekday: number; start_time: string; end_time: string }>;
};

function initialSchedule(schedules: ScheduleDraft[], timezone: string) {
  const today = clubLocalDate(timezone);
  return (
    scheduleForDate(schedules, today) ??
    schedules.find((schedule) => !schedule.superseded_at) ??
    null
  );
}

export function CoachAvailabilityEditor({
  coachId,
  timezone,
  schedules,
  unavailability,
}: {
  coachId: string;
  timezone: string;
  schedules: ScheduleDraft[];
  unavailability: Array<{
    id: string;
    category: string;
    starts_at: string;
    ends_at: string;
    full_day?: boolean;
    note: string | null;
    cancelled_at: string | null;
  }>;
}) {
  const staff = useCoachTerminology();
  const copy = coachAvailabilityMessages("en", staff.key);
  const current = initialSchedule(schedules, timezone);
  const saving = useRef(false);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [effectiveStart, setEffectiveStart] = useState(current?.effective_start ?? "");
  const [effectiveEnd, setEffectiveEnd] = useState(current?.effective_end ?? "");
  const [intervals, setIntervals] = useState<IntervalDraft[]>(
    current?.intervals.map((interval) => ({
      weekday: interval.weekday,
      start_time: interval.start_time.slice(0, 5),
      end_time: interval.end_time.slice(0, 5),
    })) ?? []
  );
  const [category, setCategory] = useState("vacation");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [fullDay, setFullDay] = useState(true);
  const [note, setNote] = useState("");

  function run(action: () => Promise<{ ok: boolean; message: string }>) {
    if (saving.current) return;
    saving.current = true;
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await action();
      saving.current = false;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMessage(result.message);
    });
  }

  return (
    <div className="space-y-6">
      {error ? <ModuleAlert tone="danger">{error}</ModuleAlert> : null}
      {message ? <ModuleAlert tone="success">{message}</ModuleAlert> : null}
      <p className="text-sm text-content-muted">
        {copy.timezone}: {timezone}
      </p>

      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          run(() =>
            saveCoachWeeklyAvailabilityAction({
              coachId,
              effectiveStart,
              effectiveEnd,
              intervals,
            })
          );
        }}
      >
        <p className="text-sm font-semibold text-heading">{copy.editWeekly}</p>
        <label className={ui.label}>
          {copy.effectiveStart}
          <input
            className={ui.input}
            type="date"
            required
            value={effectiveStart}
            onChange={(event) => setEffectiveStart(event.target.value)}
          />
        </label>
        <label className={ui.label}>
          {copy.effectiveEnd}
          <input
            className={ui.input}
            type="date"
            value={effectiveEnd}
            onChange={(event) => setEffectiveEnd(event.target.value)}
          />
        </label>
        {intervals.map((interval, index) => (
          <div key={`${interval.weekday}-${index}`} className="grid gap-3 md:grid-cols-4">
            <label className={ui.label}>
              {copy.week}
              <select
                className={ui.input}
                value={interval.weekday}
                onChange={(event) => {
                  const next = [...intervals];
                  next[index] = { ...interval, weekday: Number(event.target.value) };
                  setIntervals(next);
                }}
              >
                {WEEKDAYS.map((day) => (
                  <option key={day.id} value={day.id}>
                    {day.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={ui.label}>
              {copy.start}
              <input
                className={ui.input}
                type="time"
                value={interval.start_time}
                onChange={(event) => {
                  const next = [...intervals];
                  next[index] = { ...interval, start_time: event.target.value };
                  setIntervals(next);
                }}
              />
            </label>
            <label className={ui.label}>
              {copy.end}
              <input
                className={ui.input}
                type="time"
                value={interval.end_time}
                onChange={(event) => {
                  const next = [...intervals];
                  next[index] = { ...interval, end_time: event.target.value };
                  setIntervals(next);
                }}
              />
            </label>
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => setIntervals(intervals.filter((_, itemIndex) => itemIndex !== index))}
            >
              {copy.unavailableDay}
            </button>
          </div>
        ))}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={ui.btnSecondary}
            onClick={() =>
              setIntervals([...intervals, { weekday: 1, start_time: "16:00", end_time: "20:00" }])
            }
          >
            {copy.weekly}
          </button>
          <button className={ui.btnPrimary} type="submit" disabled={pending}>
            {copy.save}
          </button>
        </div>
        <p className="text-sm text-content-muted">
          A weekday with no intervals is saved as unavailable. Days stay not configured until a weekly schedule is saved.
        </p>
      </form>

      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          run(() =>
            createCoachUnavailabilityAction({
              coachId,
              category,
              startDate,
              startTime,
              endDate,
              endTime,
              fullDay,
              note,
            })
          );
        }}
      >
        <p className="text-sm font-semibold text-heading">{copy.addUnavailability}</p>
        <label className={ui.label}>
          {copy.category}
          <select className={ui.input} value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="vacation">{copy.vacation}</option>
            <option value="sick_leave">{copy.sickLeave}</option>
            <option value="personal">{copy.personal}</option>
            <option value="other">{copy.other}</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-content">
          <input
            type="checkbox"
            checked={fullDay}
            onChange={(event) => setFullDay(event.target.checked)}
          />
          {copy.fullDay}
        </label>
        <label className={ui.label}>
          {copy.start}
          <input className={ui.input} type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </label>
        <label className={ui.label}>
          {copy.end}
          <input className={ui.input} type="date" required value={endDate} onChange={(event) => setEndDate(event.target.value)} />
        </label>
        {fullDay ? null : (
          <div className="grid gap-3 md:grid-cols-2">
            <label className={ui.label}>
              {copy.start}
              <input className={ui.input} type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
            </label>
            <label className={ui.label}>
              {copy.end}
              <input className={ui.input} type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} />
            </label>
          </div>
        )}
        <label className={ui.label}>
          {copy.note}
          <textarea className={ui.input} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} />
        </label>
        <button className={ui.btnPrimary} type="submit" disabled={pending}>
          {copy.save}
        </button>
      </form>

      <div className="space-y-3">
        <p className="text-sm font-semibold text-heading">{copy.unavailability}</p>
        {unavailability.length === 0 ? (
          <p className="text-sm text-content-muted">{copy.empty}</p>
        ) : (
          unavailability.map((item) => (
            <div key={item.id} className="rounded-2xl border border-panel p-3">
              <p className="text-sm text-heading">
                {item.category} · {formatClubDateTime(item.starts_at, timezone, { fullDay: item.full_day })} – {formatClubDateTime(item.ends_at, timezone, { fullDay: item.full_day, end: true })}
              </p>
              {item.note ? <p className="text-sm text-content-muted">{item.note}</p> : null}
              {item.cancelled_at ? (
                <p className="text-sm text-content-muted">{copy.cancelled}</p>
              ) : (
                <button
                  type="button"
                  className={ui.btnSecondary}
                  disabled={pending}
                  onClick={() => run(() => cancelCoachUnavailabilityAction(coachId, item.id))}
                >
                  {copy.cancelUnavailability}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
