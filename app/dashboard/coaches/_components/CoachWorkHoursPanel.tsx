"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  CoachWorkRecordDialog,
  draftFromRecord,
  type CoachWorkDraftInput,
} from "@/app/dashboard/coaches/_components/CoachWorkRecordDialog";
import {
  correctApprovedCoachWorkRecordAction,
  saveCoachWorkDraftAction,
  submitCoachWorkRecordAction,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import type { CoachWorkWorkspace } from "@/app/dashboard/coaches/_lib/coach-work-hours-actions";
import {
  canEditWorkRecord,
  canSubmitWorkRecord,
  formatDurationMinutes,
  localTimeFromInstant,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";
import { formatIsoDateDisplay } from "@/app/dashboard/training-sessions/_lib/date";

const copy = coachWorkHoursMessages();

export function CoachWorkHoursPanel({
  workspace,
}: {
  workspace: CoachWorkWorkspace;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<CoachWorkDraftInput | null>(null);
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [correctionReason, setCorrectionReason] = useState("");

  const initial = useMemo(() => editing, [editing]);

  function refresh() {
    startTransition(() => {
      router.refresh();
    });
  }

  async function save(input: CoachWorkDraftInput, submit: boolean) {
    setError(null);
    const result = await saveCoachWorkDraftAction({
      recordId: input.recordId,
      coachId: workspace.coachId,
      trainingSessionId: input.trainingSessionId,
      workDate: input.workDate,
      startLocal: input.startLocal,
      endLocal: input.endLocal,
      workType: input.workType,
      description: input.description,
      submit,
    });
    if (!result.ok) {
      setError(result.message ?? "Work could not be saved.");
      return;
    }
    setOpen(false);
    setEditing(null);
    refresh();
  }

  if (!workspace.available) {
    return <ModuleAlert>{workspace.message ?? copy.schemaUnavailable}</ModuleAlert>;
  }

  return (
    <div className="space-y-4">
      {workspace.message ? <ModuleAlert>{workspace.message}</ModuleAlert> : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-content-muted">{copy.recentEntries}</p>
        {workspace.coachId ? (
          <button
            type="button"
            className={ui.btnPrimary}
            onClick={() => {
              setEditing(null);
              setError(null);
              setOpen(true);
            }}
          >
            {copy.recordWork}
          </button>
        ) : null}
      </div>
      {workspace.records.length === 0 ? (
        <p className="rounded-2xl border border-panel bg-panel-inset px-4 py-5 text-sm text-content-subtle">
          {copy.emptyRecent}
        </p>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {workspace.records.map((record) => (
              <div
                key={record.id}
                className="rounded-2xl border border-panel bg-panel-inset p-4"
              >
                <p className="font-medium text-heading">
                  {formatIsoDateDisplay(record.work_date)}
                </p>
                <p className="mt-1 text-sm text-content-muted">
                  {record.work_type === "TRAINING" ? copy.training : copy.other}
                  {" · "}
                  {formatDurationMinutes(record.duration_minutes)}
                </p>
                <p className="mt-1 text-sm text-content">
                  {copy[record.status]}
                  {record.status === "rejected" && record.rejection_reason
                    ? ` — ${record.rejection_reason}`
                    : ""}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {canEditWorkRecord(record.status) ? (
                    <button
                      type="button"
                      className={ui.btnSecondary}
                      onClick={() => {
                        setEditing(
                          draftFromRecord(
                            record,
                            localTimeFromInstant(
                              record.started_at,
                              workspace.timeZone
                            ),
                            localTimeFromInstant(
                              record.ended_at,
                              workspace.timeZone
                            )
                          )
                        );
                        setError(null);
                        setOpen(true);
                      }}
                    >
                      {copy.edit}
                    </button>
                  ) : null}
                  {workspace.isManager && record.status === "approved" ? (
                    <button
                      type="button"
                      className={ui.btnSecondary}
                      onClick={() => {
                        setCorrectingId(record.id);
                        setCorrectionReason("");
                        setEditing(
                          draftFromRecord(
                            record,
                            localTimeFromInstant(
                              record.started_at,
                              workspace.timeZone
                            ),
                            localTimeFromInstant(
                              record.ended_at,
                              workspace.timeZone
                            )
                          )
                        );
                      }}
                    >
                      {copy.correctApproved}
                    </button>
                  ) : null}
                  {canSubmitWorkRecord(record.status) ? (
                    <button
                      type="button"
                      className={ui.btnPrimary}
                      disabled={pending}
                      onClick={async () => {
                        const result = await submitCoachWorkRecordAction(
                          record.id
                        );
                        if (!result.ok) {
                          setError(result.message ?? "Work could not be submitted.");
                          return;
                        }
                        refresh();
                      }}
                    >
                      {copy.submitForApproval}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          <div className={`${ui.tableWrap} hidden md:block`}>
            <table className={ui.table}>
              <thead className={ui.thead}>
                <tr>
                  <th className={ui.th}>{copy.date}</th>
                  <th className={ui.th}>{copy.workType}</th>
                  <th className={ui.th}>{copy.duration}</th>
                  <th className={ui.th}>{copy.status}</th>
                  <th className={ui.th}></th>
                </tr>
              </thead>
              <tbody>
                {workspace.records.map((record) => (
                  <tr key={record.id} className={ui.tr}>
                    <td className={ui.td}>{formatIsoDateDisplay(record.work_date)}</td>
                    <td className={ui.td}>
                      {record.work_type === "TRAINING" ? copy.training : copy.other}
                    </td>
                    <td className={ui.td}>
                      {formatDurationMinutes(record.duration_minutes)}
                    </td>
                    <td className={ui.td}>
                      {copy[record.status]}
                      {record.status === "rejected" && record.rejection_reason
                        ? ` — ${record.rejection_reason}`
                        : ""}
                    </td>
                    <td className={ui.td}>
                      <div className="flex flex-wrap gap-2">
                        {canEditWorkRecord(record.status) ? (
                          <button
                            type="button"
                            className={ui.link}
                            onClick={() => {
                              setEditing(
                                draftFromRecord(
                                  record,
                                  localTimeFromInstant(
                                    record.started_at,
                                    workspace.timeZone
                                  ),
                                  localTimeFromInstant(
                                    record.ended_at,
                                    workspace.timeZone
                                  )
                                )
                              );
                              setError(null);
                              setOpen(true);
                            }}
                          >
                            {copy.edit}
                          </button>
                        ) : null}
                        {workspace.isManager && record.status === "approved" ? (
                          <button
                            type="button"
                            className={ui.link}
                            onClick={() => {
                              setCorrectingId(record.id);
                              setCorrectionReason("");
                              setEditing(
                                draftFromRecord(
                                  record,
                                  localTimeFromInstant(
                                    record.started_at,
                                    workspace.timeZone
                                  ),
                                  localTimeFromInstant(
                                    record.ended_at,
                                    workspace.timeZone
                                  )
                                )
                              );
                            }}
                          >
                            {copy.correctApproved}
                          </button>
                        ) : null}
                        {canSubmitWorkRecord(record.status) ? (
                          <button
                            type="button"
                            className={ui.link}
                            disabled={pending}
                            onClick={async () => {
                              const result = await submitCoachWorkRecordAction(
                                record.id
                              );
                              if (!result.ok) {
                                setError(result.message ?? "Work could not be submitted.");
                                return;
                              }
                              refresh();
                            }}
                          >
                            {copy.submitForApproval}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {error && !open ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      {correctingId && editing ? (
        <div className="rounded-2xl border border-panel bg-panel-inset p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={ui.label}>
              {copy.date}
              <input
                className={ui.input}
                type="date"
                value={editing.workDate}
                onChange={(event) =>
                  setEditing({ ...editing, workDate: event.target.value })
                }
              />
            </label>
            <label className={ui.label}>
              {copy.actualStart}
              <input
                className={ui.input}
                type="time"
                value={editing.startLocal}
                onChange={(event) =>
                  setEditing({ ...editing, startLocal: event.target.value })
                }
              />
            </label>
            <label className={ui.label}>
              {copy.actualEnd}
              <input
                className={ui.input}
                type="time"
                value={editing.endLocal}
                onChange={(event) =>
                  setEditing({ ...editing, endLocal: event.target.value })
                }
              />
            </label>
          </div>
          <label className={`${ui.label} mt-3`}>
            {copy.correctionReason}
            <input
              className={ui.input}
              value={correctionReason}
              onChange={(event) => setCorrectionReason(event.target.value)}
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={ui.btnPrimary}
              disabled={pending}
              onClick={async () => {
                const result = await correctApprovedCoachWorkRecordAction({
                  recordId: correctingId,
                  workDate: editing.workDate,
                  startLocal: editing.startLocal,
                  endLocal: editing.endLocal,
                  description: editing.description,
                  reason: correctionReason,
                });
                if (!result.ok) {
                  setError(result.message ?? "Approved work could not be corrected.");
                  return;
                }
                setCorrectingId(null);
                setEditing(null);
                refresh();
              }}
            >
              {copy.correctApproved}
            </button>
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => {
                setCorrectingId(null);
                setEditing(null);
              }}
            >
              {copy.cancel}
            </button>
          </div>
        </div>
      ) : null}
      <CoachWorkRecordDialog
        open={open}
        busy={pending}
        error={error}
        sessions={workspace.sessions}
        initial={initial}
        onCancel={() => {
          setOpen(false);
          setEditing(null);
        }}
        onSaveDraft={(input) => {
          void save(input, false);
        }}
        onSubmit={(input) => {
          void save(input, true);
        }}
      />
    </div>
  );
}
