"use client";

import { useState, useTransition } from "react";
import { ExclamationCircleIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { createScheduleAction } from "@/app/dashboard/schedules/_lib/actions";
import type {
  ScheduleActionResult,
  ScheduleGroupOption,
  ScheduleLocationOption,
} from "@/app/dashboard/schedules/_lib/types";
import { WEEKDAY_OPTIONS } from "@/app/dashboard/schedules/_lib/weekday";

type AddScheduleFormProps = {
  groups: ScheduleGroupOption[];
  locations: ScheduleLocationOption[];
};

export function AddScheduleForm({ groups, locations }: AddScheduleFormProps) {
  const [form, setForm] = useState({
    group_id: "",
    location_id: "",
    weekday: "1",
    start_time: "",
    end_time: "",
    notes: "",
  });
  const [feedback, setFeedback] = useState<ScheduleActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleChange(
    event: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
    setFeedback(null);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    const formData = new FormData();
    formData.set("group_id", form.group_id);
    formData.set("location_id", form.location_id);
    formData.set("weekday", form.weekday);
    formData.set("start_time", form.start_time);
    formData.set("end_time", form.end_time);
    formData.set("notes", form.notes);

    startTransition(async () => {
      const result = await createScheduleAction(
        { ok: false, message: "" },
        formData
      );
      setFeedback(result);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {feedback && !feedback.ok ? (
        <p className="flex items-start gap-2 text-sm text-danger" role="alert">
          <ExclamationCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{feedback.message}</span>
        </p>
      ) : null}

      <div>
        <label className={ui.label} htmlFor="schedule-group">
          Group
        </label>
        <select
          id="schedule-group"
          name="group_id"
          className={ui.input}
          value={form.group_id}
          onChange={handleChange}
          required
          disabled={isPending || groups.length === 0}
        >
          <option value="">Select a group</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.program_name
                ? `${group.name} (${group.program_name})`
                : group.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className={ui.label} htmlFor="schedule-location">
          Location
        </label>
        <select
          id="schedule-location"
          name="location_id"
          className={ui.input}
          value={form.location_id}
          onChange={handleChange}
          required
          disabled={isPending || locations.length === 0}
        >
          <option value="">Select a location</option>
          {locations.map((location) => (
            <option key={location.id} value={location.id}>
              {location.name}
            </option>
          ))}
        </select>
        <p className="mt-2 text-xs text-content-subtle">
          Multiple groups may use the same location at the same time. Capacity
          is advisory only and never blocks save.
        </p>
      </div>

      <div>
        <label className={ui.label} htmlFor="schedule-weekday">
          Weekday
        </label>
        <select
          id="schedule-weekday"
          name="weekday"
          className={ui.input}
          value={form.weekday}
          onChange={handleChange}
          required
          disabled={isPending}
        >
          {WEEKDAY_OPTIONS.map((day) => (
            <option key={day.value} value={day.value}>
              {day.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={ui.label} htmlFor="schedule-start-time">
            Start time
          </label>
          <input
            id="schedule-start-time"
            name="start_time"
            type="time"
            className={ui.input}
            value={form.start_time}
            onChange={handleChange}
            required
            disabled={isPending}
          />
        </div>

        <div>
          <label className={ui.label} htmlFor="schedule-end-time">
            End time
          </label>
          <input
            id="schedule-end-time"
            name="end_time"
            type="time"
            className={ui.input}
            value={form.end_time}
            onChange={handleChange}
            required
            disabled={isPending}
          />
        </div>
      </div>
      <p className="text-xs text-content-subtle">
        Times are club-local wall-clock values (24-hour). Midnight-crossing
        schedules are not supported in v1.
      </p>

      <div>
        <label className={ui.label} htmlFor="schedule-notes">
          Notes
        </label>
        <textarea
          id="schedule-notes"
          name="notes"
          className={ui.input}
          rows={3}
          value={form.notes}
          onChange={handleChange}
          disabled={isPending}
          placeholder="Optional"
        />
      </div>

      <button
        type="submit"
        className={ui.btnPrimary}
        disabled={isPending || groups.length === 0 || locations.length === 0}
      >
        {isPending ? "Saving…" : "Create schedule"}
      </button>
    </form>
  );
}
