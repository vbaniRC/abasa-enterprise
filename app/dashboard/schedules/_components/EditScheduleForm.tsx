"use client";

import { useState, useTransition } from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  deactivateScheduleAction,
  reactivateScheduleAction,
  updateScheduleAction,
} from "@/app/dashboard/schedules/_lib/actions";
import type {
  ScheduleActionResult,
  ScheduleDetail,
  ScheduleGroupOption,
  ScheduleLocationOption,
} from "@/app/dashboard/schedules/_lib/types";
import { WEEKDAY_OPTIONS } from "@/app/dashboard/schedules/_lib/weekday";

type EditScheduleFormProps = {
  schedule: ScheduleDetail;
  groups: ScheduleGroupOption[];
  locations: ScheduleLocationOption[];
};

function toFormState(schedule: ScheduleDetail) {
  return {
    group_id: schedule.group_id,
    location_id: schedule.location_id,
    weekday: String(schedule.weekday),
    start_time: schedule.start_time,
    end_time: schedule.end_time,
    notes: schedule.notes ?? "",
  };
}

export function EditScheduleForm({
  schedule,
  groups,
  locations,
}: EditScheduleFormProps) {
  const [form, setForm] = useState(() => toFormState(schedule));
  const [active, setActive] = useState(schedule.active);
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
      const result = await updateScheduleAction(
        schedule.id,
        { ok: false, message: "" },
        formData
      );
      setFeedback(result);
    });
  }

  function handleDeactivate() {
    if (isPending) {
      return;
    }

    startTransition(async () => {
      const result = await deactivateScheduleAction(schedule.id);
      setFeedback(result);
      if (result.ok) {
        setActive(false);
      }
    });
  }

  function handleReactivate() {
    if (isPending) {
      return;
    }

    startTransition(async () => {
      const result = await reactivateScheduleAction(schedule.id);
      setFeedback(result);
      if (result.ok) {
        setActive(true);
      }
    });
  }

  return (
    <div className="space-y-8">
      <form onSubmit={handleSubmit} className="space-y-5">
        {feedback ? (
          <p
            className={`flex items-start gap-2 text-sm ${
              feedback.ok ? "text-success" : "text-danger"
            }`}
            role="status"
          >
            {feedback.ok ? (
              <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <ExclamationCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </p>
        ) : null}

        <div>
          <label className={ui.label} htmlFor="edit-schedule-group">
            Group
          </label>
          <select
            id="edit-schedule-group"
            name="group_id"
            className={ui.input}
            value={form.group_id}
            onChange={handleChange}
            required
            disabled={isPending || groups.length === 0}
          >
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
          <label className={ui.label} htmlFor="edit-schedule-location">
            Location
          </label>
          <select
            id="edit-schedule-location"
            name="location_id"
            className={ui.input}
            value={form.location_id}
            onChange={handleChange}
            required
            disabled={isPending || locations.length === 0}
          >
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.active
                  ? location.name
                  : `${location.name} (inactive)`}
              </option>
            ))}
          </select>
          <p className="mt-2 text-xs text-content-subtle">
            An inactive location already linked to this schedule can be kept.
            Choosing a different inactive location is not allowed.
          </p>
        </div>

        <div>
          <label className={ui.label} htmlFor="edit-schedule-weekday">
            Weekday
          </label>
          <select
            id="edit-schedule-weekday"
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
            <label className={ui.label} htmlFor="edit-schedule-start-time">
              Start time
            </label>
            <input
              id="edit-schedule-start-time"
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
            <label className={ui.label} htmlFor="edit-schedule-end-time">
              End time
            </label>
            <input
              id="edit-schedule-end-time"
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

        <div>
          <label className={ui.label} htmlFor="edit-schedule-notes">
            Notes
          </label>
          <textarea
            id="edit-schedule-notes"
            name="notes"
            className={ui.input}
            rows={3}
            value={form.notes}
            onChange={handleChange}
            disabled={isPending}
            placeholder="Optional"
          />
        </div>

        <button type="submit" className={ui.btnPrimary} disabled={isPending}>
          {isPending ? "Saving…" : "Save changes"}
        </button>
      </form>

      <div className="space-y-3 rounded-2xl border border-panel bg-panel-inset p-4">
        <div>
          <p className="text-sm font-medium text-heading">Status</p>
          <p className="mt-1 text-sm text-content-muted">
            {active
              ? "This schedule is active as a recurring weekly template."
              : "This schedule is inactive. Historical references stay intact."}
          </p>
        </div>

        {active ? (
          <button
            type="button"
            className={ui.btnSecondary}
            disabled={isPending}
            onClick={handleDeactivate}
          >
            Deactivate schedule
          </button>
        ) : (
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={isPending}
            onClick={handleReactivate}
          >
            Reactivate schedule
          </button>
        )}
      </div>
    </div>
  );
}
