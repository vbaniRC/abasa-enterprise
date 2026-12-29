"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  durationMinutesFromLocalRange,
  formatDurationMinutes,
  previewDurationMinutes,
  sliceTimeHm,
  type CoachWorkRecord,
  type CoachWorkSessionOption,
  type CoachWorkType,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";

const copy = coachWorkHoursMessages();

export type CoachWorkDraftInput = {
  recordId?: string | null;
  workDate: string;
  trainingSessionId: string | null;
  startLocal: string;
  endLocal: string;
  workType: CoachWorkType;
  description: string;
};

export function CoachWorkRecordDialog({
  open,
  busy,
  error,
  sessions,
  timeZone,
  initial,
  onCancel,
  onSaveDraft,
  onSubmit,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  sessions: CoachWorkSessionOption[];
  timeZone: string;
  initial?: Partial<CoachWorkDraftInput> | null;
  onCancel: () => void;
  onSaveDraft: (input: CoachWorkDraftInput) => void;
  onSubmit: (input: CoachWorkDraftInput) => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [workDate, setWorkDate] = useState(initial?.workDate ?? "");
  const [workType, setWorkType] = useState<CoachWorkType>(
    initial?.workType ?? "TRAINING"
  );
  const [sessionId, setSessionId] = useState(initial?.trainingSessionId ?? "");
  const [startLocal, setStartLocal] = useState(initial?.startLocal ?? "18:00");
  const [endLocal, setEndLocal] = useState(initial?.endLocal ?? "19:00");
  const [description, setDescription] = useState(initial?.description ?? "");

  useEffect(() => {
    if (!open) {
      return;
    }
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.scrollTo({ top: 0 });
    dialogRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onCancel();
      }
    }
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      if (previous && document.contains(previous)) {
        previous.focus();
      }
    };
  }, [open, busy, onCancel]);

  const duration = useMemo(() => {
    if (workDate) {
      return durationMinutesFromLocalRange({
        workDate,
        startLocal,
        endLocal,
        timeZone,
      });
    }
    return previewDurationMinutes(startLocal, endLocal);
  }, [workDate, startLocal, endLocal, timeZone]);

  function applySession(id: string) {
    setSessionId(id);
    const session = sessions.find((item) => item.id === id);
    if (!session) {
      return;
    }
    setWorkDate(session.session_date);
    setStartLocal(sliceTimeHm(session.start_time) || "18:00");
    setEndLocal(sliceTimeHm(session.end_time) || "19:00");
  }

  function currentInput(): CoachWorkDraftInput {
    return {
      recordId: initial?.recordId ?? null,
      workDate,
      trainingSessionId: workType === "TRAINING" ? sessionId || null : null,
      startLocal,
      endLocal,
      workType,
      description,
    };
  }

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center">
      <div className="absolute inset-0 bg-[rgb(2_6_23/0.72)]" aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-panel bg-surface-overlay p-6 text-content shadow-panel"
      >
        <h2 id={titleId} className="text-lg font-semibold text-heading">
          {copy.recordWork}
        </h2>
        <div className="mt-4 grid gap-4">
          <label className={ui.label}>
            {copy.workType}
            <select
              className={ui.input}
              value={workType}
              onChange={(event) =>
                setWorkType(event.target.value as CoachWorkType)
              }
            >
              <option value="TRAINING">{copy.training}</option>
              <option value="OTHER">{copy.other}</option>
            </select>
          </label>
          {workType === "TRAINING" ? (
            <label className={ui.label}>
              {copy.trainingSession}
              <select
                className={ui.input}
                value={sessionId}
                onChange={(event) => applySession(event.target.value)}
              >
                <option value="">{copy.selectSession}</option>
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={ui.label}>
            {copy.date}
            <input
              className={ui.input}
              type="date"
              value={workDate}
              onChange={(event) => setWorkDate(event.target.value)}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={ui.label}>
              {copy.actualStart}
              <input
                className={ui.input}
                type="time"
                value={startLocal}
                onChange={(event) => setStartLocal(event.target.value)}
              />
            </label>
            <label className={ui.label}>
              {copy.actualEnd}
              <input
                className={ui.input}
                type="time"
                value={endLocal}
                onChange={(event) => setEndLocal(event.target.value)}
              />
            </label>
          </div>
          <p className="text-sm text-content-muted">
            {copy.duration}:{" "}
            {duration && duration > 0
              ? formatDurationMinutes(duration)
              : "—"}
          </p>
          <label className={ui.label}>
            {copy.description}
            <textarea
              className={ui.input}
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
        </div>
        {error ? (
          <p className="mt-3 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            className={ui.btnSecondary}
            disabled={busy}
            onClick={onCancel}
          >
            {copy.cancel}
          </button>
          <button
            type="button"
            className={ui.btnSecondary}
            disabled={busy}
            onClick={() => onSaveDraft(currentInput())}
          >
            {copy.saveDraft}
          </button>
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={busy}
            onClick={() => onSubmit(currentInput())}
          >
            {copy.submitForApproval}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export function draftFromRecord(
  record: CoachWorkRecord,
  startLocal: string,
  endLocal: string
): CoachWorkDraftInput {
  return {
    recordId: record.id,
    workDate: record.work_date,
    trainingSessionId: record.training_session_id,
    startLocal,
    endLocal,
    workType: record.work_type,
    description: record.description ?? "",
  };
}
