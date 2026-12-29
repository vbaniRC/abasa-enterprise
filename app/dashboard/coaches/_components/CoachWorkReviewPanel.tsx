"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  approveCoachWorkRecordAction,
  correctApprovedCoachWorkRecordAction,
  rejectCoachWorkRecordAction,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import type { CoachWorkWorkspace } from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import {
  canApproveWorkRecord,
  durationMinutesFromTimestamps,
  formatDurationMinutes,
  formatWorkInstant,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";
import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";


function localHm(iso: string | null, timeZone: string) {
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

function measuredLabel(
  record: CoachWorkWorkspace["records"][number],
  timeZone: string
) {
  const start = record.measured_started_at ?? record.started_at;
  const end = record.measured_ended_at;
  if (!end) {
    return `${formatWorkInstant(start, timeZone)} → open`;
  }
  const duration = durationMinutesFromTimestamps(start, end);
  return `${formatWorkInstant(start, timeZone)} → ${formatWorkInstant(
    end,
    timeZone
  )} · ${formatDurationMinutes(duration)}`;
}

function statusLabel(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function auditLabel(action: string) {
  if (action === "timer_started") return "Timer started";
  if (action === "closed") return "Training closed";
  if (action === "corrected") return "Times corrected";
  if (action === "approved") return "Approved";
  if (action === "rejected") return "Rejected";
  if (action === "submitted") return "Submitted";
  return action;
}

function sessionLabel(value: string | null | undefined) {
  if (!value) {
    return "—";
  }
  const match = /^(\d{4}-\d{2}-\d{2})(.*)$/.exec(value);
  if (!match) {
    return value;
  }
  return `${formatIsoDateDisplay(match[1])}${match[2]}`;
}

function approvedLabel(
  record: CoachWorkWorkspace["records"][number],
  timeZone: string
) {
  if (!record.ended_at) {
    return "Not finalized";
  }
  const duration =
    record.duration_minutes === null
      ? "—"
      : formatDurationMinutes(record.duration_minutes);
  return `${formatWorkInstant(record.started_at, timeZone)} → ${formatWorkInstant(
    record.ended_at,
    timeZone
  )} · ${duration}`;
}

export function CoachWorkReviewPanel({
  workspace,
}: {
  workspace: CoachWorkWorkspace;
}) {
  const staff = useCoachTerminology();
  const copy = coachWorkHoursMessages("en", staff.key);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [correction, setCorrection] = useState({
    workDate: "",
    startLocal: "",
    endLocal: "",
    reason: "",
  });

  function refresh() {
    startTransition(() => {
      router.refresh();
    });
  }

  if (!workspace.available) {
    return <ModuleAlert>{workspace.message ?? copy.schemaUnavailable}</ModuleAlert>;
  }

  if (workspace.records.length === 0) {
    return (
      <p className="rounded-2xl border border-panel bg-panel-inset px-4 py-5 text-sm text-content-subtle">
        {copy.emptyReview}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {workspace.records.map((record) => {
        const canApprove = canApproveWorkRecord({
          status: record.status,
          submittedBy: record.submitted_by,
          actorId: workspace.actorId,
          isManager: true,
        });
        const canCorrect =
          (record.status === "draft" && record.attendanceClosed === true) ||
          record.status === "submitted" ||
          record.status === "approved" ||
          record.status === "rejected";

        return (
          <div
            key={record.id}
            className="rounded-2xl border border-panel bg-panel-inset p-4"
          >
            <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="font-medium text-heading">
                  {record.coachName ?? copy.coach}
                </p>
                <p className="text-sm text-content-muted">
                  {formatIsoDateDisplay(record.work_date)}
                  {" · "}
                  {sessionLabel(record.sessionLabel ?? record.description)}
                </p>
              </div>
              <p className="text-sm font-medium text-heading">
                {statusLabel(record.status)}
              </p>
            </div>

            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-content-subtle">{copy.measuredTime}</dt>
                <dd className="text-heading">
                  {measuredLabel(record, workspace.timeZone)}
                </dd>
              </div>
              <div>
                <dt className="text-content-subtle">{copy.approvedTime}</dt>
                <dd className="text-heading">
                  {approvedLabel(record, workspace.timeZone)}
                </dd>
              </div>
            </dl>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className={ui.btnPrimary}
                disabled={busy || pending || !canApprove}
                onClick={async () => {
                  if (busy || !window.confirm(copy.confirmApprove)) {
                    return;
                  }
                  setBusy(true);
                  try {
                    const result = await approveCoachWorkRecordAction(record.id);
                    if (!result.ok) {
                      setError(result.message ?? "Work could not be approved.");
                      return;
                    }
                    setError(null);
                    refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {copy.approve}
              </button>
              <button
                type="button"
                className={ui.btnDanger}
                disabled={busy || pending || record.status !== "submitted"}
                onClick={() => {
                  setRejectingId(record.id);
                  setCorrectingId(null);
                  setReason("");
                  setError(null);
                }}
              >
                {copy.reject}
              </button>
              <button
                type="button"
                className={ui.btnSecondary}
                disabled={busy || pending || !canCorrect}
                onClick={() => {
                  setCorrectingId(record.id);
                  setRejectingId(null);
                  setCorrection({
                    workDate: record.work_date,
                    startLocal: localHm(record.started_at, workspace.timeZone),
                    endLocal: localHm(record.ended_at, workspace.timeZone),
                    reason: "",
                  });
                  setError(null);
                }}
              >
                {copy.correctApproved}
              </button>
            </div>
            {!canApprove && record.status === "submitted" ? (
              <p className="mt-2 text-xs text-content-muted">
                {copy.selfApprovalBlocked}
              </p>
            ) : null}

            {rejectingId === record.id ? (
              <div className="mt-3 space-y-2">
                <label className={ui.label}>
                  {copy.rejectionReason}
                  <input
                    className={ui.input}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className={ui.btnDanger}
                  disabled={busy || pending}
                  onClick={async () => {
                    if (busy) {
                      return;
                    }
                    setBusy(true);
                    try {
                      const result = await rejectCoachWorkRecordAction(
                        record.id,
                        reason
                      );
                      if (!result.ok) {
                        setError(result.message ?? "Work could not be rejected.");
                        return;
                      }
                      setRejectingId(null);
                      refresh();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {copy.reject}
                </button>
              </div>
            ) : null}

            {correctingId === record.id ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <label className={ui.label}>
                  {copy.date}
                  <input
                    className={ui.input}
                    type="date"
                    value={correction.workDate}
                    onChange={(event) =>
                      setCorrection((current) => ({
                        ...current,
                        workDate: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className={ui.label}>
                  {copy.actualStart}
                  <input
                    className={ui.input}
                    type="time"
                    value={correction.startLocal}
                    onChange={(event) =>
                      setCorrection((current) => ({
                        ...current,
                        startLocal: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className={ui.label}>
                  {copy.actualEnd}
                  <input
                    className={ui.input}
                    type="time"
                    value={correction.endLocal}
                    onChange={(event) =>
                      setCorrection((current) => ({
                        ...current,
                        endLocal: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className={ui.label}>
                  {copy.correctionReason}
                  <input
                    className={ui.input}
                    value={correction.reason}
                    onChange={(event) =>
                      setCorrection((current) => ({
                        ...current,
                        reason: event.target.value,
                      }))
                    }
                  />
                </label>
                <button
                  type="button"
                  className={ui.btnPrimary}
                  disabled={busy || pending}
                  onClick={async () => {
                    if (busy) {
                      return;
                    }
                    setBusy(true);
                    try {
                      const result = await correctApprovedCoachWorkRecordAction({
                        recordId: record.id,
                        workDate: correction.workDate,
                        startLocal: correction.startLocal,
                        endLocal: correction.endLocal,
                        reason: correction.reason,
                      });
                      if (!result.ok) {
                        setError(result.message ?? "Work times could not be corrected.");
                        return;
                      }
                      setCorrectingId(null);
                      refresh();
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Save correction
                </button>
              </div>
            ) : null}

            {record.audit && record.audit.length > 0 ? (
              <div className="mt-4">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
                  {copy.auditHistory}
                </p>
                <ul className="mt-2 space-y-1 text-sm text-content-muted">
                  {record.audit.map((entry) => (
                    <li key={entry.id}>
                      {auditLabel(entry.action)}
                      {entry.created_at
                        ? ` · ${formatWorkInstant(entry.created_at, workspace.timeZone)}`
                        : ""}
                      {entry.reason ? ` · ${entry.reason}` : ""}
                      {entry.before_values?.measured_started_at
                        ? ` · original start ${formatWorkInstant(
                            String(entry.before_values.measured_started_at),
                            workspace.timeZone
                          )}`
                        : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
