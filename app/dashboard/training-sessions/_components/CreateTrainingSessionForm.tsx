"use client";

import { useState, useTransition } from "react";
import { ExclamationCircleIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { createTrainingSessionFromScheduleAction } from "@/app/dashboard/training-sessions/_lib/actions";
import type {
  ScheduleSessionSource,
  TrainingSessionActionResult,
} from "@/app/dashboard/training-sessions/_lib/types";
import { weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";
import { formatScheduleTimeRange } from "@/app/dashboard/schedules/_lib/time";

type CreateTrainingSessionFormProps = {
  schedule: ScheduleSessionSource;
};

export function CreateTrainingSessionForm({
  schedule,
}: CreateTrainingSessionFormProps) {
  const [sessionDate, setSessionDate] = useState("");
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState<TrainingSessionActionResult | null>(
    null
  );
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    const formData = new FormData();
    formData.set("schedule_id", schedule.id);
    formData.set("session_date", sessionDate);
    formData.set("notes", notes);

    startTransition(async () => {
      const result = await createTrainingSessionFromScheduleAction(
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

      <div className="space-y-3 rounded-2xl border border-panel bg-panel-inset p-4">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
          Snapshot from schedule
        </p>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-content-subtle">Group</dt>
            <dd className="text-heading">{schedule.group_name}</dd>
          </div>
          <div>
            <dt className="text-content-subtle">Program</dt>
            <dd className="text-heading">{schedule.program_name ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-content-subtle">Location</dt>
            <dd className="text-heading">
              {schedule.location_active
                ? schedule.location_name
                : `${schedule.location_name} (inactive)`}
            </dd>
          </div>
          <div>
            <dt className="text-content-subtle">Weekday</dt>
            <dd className="text-heading">{weekdayLabel(schedule.weekday)}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-content-subtle">Time</dt>
            <dd className="text-heading">
              {formatScheduleTimeRange(schedule.start_time, schedule.end_time)}
            </dd>
          </div>
        </dl>
        <p className="text-xs text-content-muted">
          Group, location, and time are copied from this schedule at save time.
          Later schedule edits will not rewrite this session.
        </p>
      </div>

      <div>
        <label className={ui.label} htmlFor="training-session-date">
          Session date
        </label>
        <input
          id="training-session-date"
          name="session_date"
          type="date"
          className={ui.input}
          value={sessionDate}
          onChange={(event) => {
            setSessionDate(event.target.value);
            setFeedback(null);
          }}
          required
          disabled={isPending}
        />
        <p className="mt-2 text-xs text-content-muted">
          Must fall on {weekdayLabel(schedule.weekday)}.
        </p>
      </div>

      <div>
        <label className={ui.label} htmlFor="training-session-notes">
          Notes (optional)
        </label>
        <textarea
          id="training-session-notes"
          name="notes"
          className={ui.input}
          rows={3}
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value);
            setFeedback(null);
          }}
          disabled={isPending}
          placeholder="Operational note for this date only. Do not store sensitive medical information."
        />
      </div>

      <button type="submit" className={ui.btnPrimary} disabled={isPending}>
        {isPending ? "Creating…" : "Create training session"}
      </button>
    </form>
  );
}
