"use client";

import { useMemo, useState, useTransition } from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  closeTrainingSessionAttendanceAction,
  reopenTrainingSessionAttendanceAction,
  saveTrainingSessionAttendanceAction,
} from "@/app/dashboard/training-sessions/_lib/actions";
import {
  buildAttendanceSavePayload,
  formatAttendanceCountsLabel,
  type AttendanceMarkValue,
} from "@/app/dashboard/training-sessions/_lib/attendance";
import type {
  TrainingSessionActionResult,
  TrainingSessionAttendanceState,
} from "@/app/dashboard/training-sessions/_lib/types";
import { MemberAvatar } from "@/components/member/MemberAvatar";

type SessionAttendancePanelProps = {
  sessionId: string;
  attendance: TrainingSessionAttendanceState;
  canManage: boolean;
  canReopen?: boolean;
};

type AttendanceDraft = {
  signature: string;
  values: Record<number, AttendanceMarkValue>;
};

type AttendanceSavedBaseline = {
  signature: string;
  sources: { member_id: number; status: AttendanceMarkValue }[];
};

const STATUS_OPTIONS: {
  value: AttendanceMarkValue;
  label: string;
}[] = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "justified", label: "Justified" },
  { value: "unmarked", label: "Unmarked" },
];

function initialPending(
  attendance: TrainingSessionAttendanceState
): Record<number, AttendanceMarkValue> {
  const pending: Record<number, AttendanceMarkValue> = {};
  for (const member of attendance.members) {
    pending[member.id] = member.status;
  }
  return pending;
}

function attendanceSignature(
  sessionId: string,
  attendance: TrainingSessionAttendanceState
): string {
  const marks = attendance.members
    .map((member) => `${member.id}:${member.status}`)
    .join("|");
  return `${sessionId}|${attendance.session_status}|${attendance.prepared}|${attendance.attendance_closed}|${marks}`;
}

export function SessionAttendancePanel({
  sessionId,
  attendance,
  canManage,
  canReopen = false,
}: SessionAttendancePanelProps) {
  const serverPending = useMemo(
    () => initialPending(attendance),
    [attendance]
  );
  const serverSignature = useMemo(
    () => attendanceSignature(sessionId, attendance),
    [sessionId, attendance]
  );
  // Draft / post-save baseline are valid only while they match the current
  // server snapshot. Session remount (key=sessionId), refresh, or post-save
  // revalidation changes the signature and automatically discards stale marks.
  const [draft, setDraft] = useState<AttendanceDraft | null>(null);
  const [savedBaseline, setSavedBaseline] =
    useState<AttendanceSavedBaseline | null>(null);
  const [feedback, setFeedback] = useState<TrainingSessionActionResult | null>(
    null
  );
  const [isPending, startTransition] = useTransition();

  const pending =
    draft && draft.signature === serverSignature
      ? draft.values
      : serverPending;

  const serverSavedSources = useMemo(
    () =>
      attendance.members
        .filter((member) => member.status !== "unmarked")
        .map((member) => ({
          member_id: member.id,
          status: member.status,
        })),
    [attendance.members]
  );

  const savedSources =
    savedBaseline && savedBaseline.signature === serverSignature
      ? savedBaseline.sources
      : serverSavedSources;

  const dirtyPayload = useMemo(
    () =>
      buildAttendanceSavePayload({
        rosterMemberIds: attendance.members.map((member) => member.id),
        saved: savedSources,
        pending,
      }),
    [attendance.members, pending, savedSources]
  );

  const hasChanges = dirtyPayload.length > 0;
  const readOnly =
    !canManage ||
    !attendance.prepared ||
    attendance.session_status === "cancelled" ||
    attendance.attendance_closed;

  function setMemberStatus(memberId: number, status: AttendanceMarkValue) {
    if (readOnly || isPending) {
      return;
    }
    setFeedback(null);
    setDraft((current) => {
      const base =
        current && current.signature === serverSignature
          ? current.values
          : serverPending;
      return {
        signature: serverSignature,
        values: { ...base, [memberId]: status },
      };
    });
  }

  function handleSave() {
    if (readOnly || isPending || !hasChanges) {
      return;
    }

    startTransition(async () => {
      const result = await saveTrainingSessionAttendanceAction(
        sessionId,
        dirtyPayload
      );
      setFeedback(result);
      if (result.ok) {
        // Keep optimistic UI against the pre-revalidation signature.
        // When RSC props refresh, the signature changes and server state wins.
        const values = { ...pending };
        const sources = Object.entries(values)
          .filter(([, status]) => status !== "unmarked")
          .map(([memberId, status]) => ({
            member_id: Number(memberId),
            status,
          }));
        setDraft({ signature: serverSignature, values });
        setSavedBaseline({ signature: serverSignature, sources });
      }
    });
  }

  if (!attendance.prepared) {
    return (
      <ModuleAlert>
        Prepare the training session roster before recording Attendance.
      </ModuleAlert>
    );
  }

  if (attendance.members.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-content-muted">
          This prepared roster has no athletes. There is nothing to mark.
        </p>
        <p className="text-sm text-content-subtle">
          {formatAttendanceCountsLabel(attendance.counts)}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-content-muted">
          {formatAttendanceCountsLabel(attendance.counts)}
        </p>
        {attendance.session_status === "cancelled" ? (
          <p className="text-sm text-content-subtle">
            Cancelled sessions keep historical marks read-only.
          </p>
        ) : null}
        {attendance.attendance_closed ? (
          <p className="text-sm text-content-subtle">
            Attendance is closed.
          </p>
        ) : null}
      </div>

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

      {hasChanges && !readOnly ? (
        <p className="text-sm text-warning" role="status">
          Unsaved attendance changes
        </p>
      ) : null}

      <ul className="divide-y divide-panel">
        {attendance.members.map((member) => {
          const name = `${member.first_name} ${member.last_name}`.trim();
          const selected = pending[member.id] ?? member.status;

          return (
            <li
              key={member.id}
              className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <MemberAvatar
                  firstName={member.first_name}
                  lastName={member.last_name}
                  photoUrl={member.photoUrl}
                  size="sm"
                />
                <p className="truncate text-sm font-medium text-heading">
                  {name || "Member"}
                </p>
              </div>

              <div
                className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
                role="group"
                aria-label={`Attendance for ${name || "member"}`}
              >
                {STATUS_OPTIONS.map((option) => {
                  const isSelected = selected === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={readOnly || isPending}
                      aria-pressed={isSelected}
                      onClick={() => setMemberStatus(member.id, option.value)}
                      className={`min-h-11 rounded-md px-3 py-2 text-sm font-medium transition ${
                        isSelected
                          ? "border border-accent/40 bg-accent/15 text-accent-strong"
                          : "border border-panel bg-panel-inset text-heading hover:bg-accent/10"
                      } disabled:cursor-not-allowed disabled:opacity-60`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>

      {canManage && attendance.session_status !== "cancelled" ? (
        <div className="sticky bottom-0 flex flex-col gap-3 border-t border-panel bg-background pt-4 sm:flex-row">
          {!attendance.attendance_closed ? (
            <button
              type="button"
              className={ui.btnPrimary}
              onClick={handleSave}
              disabled={readOnly || isPending || !hasChanges}
            >
              {isPending ? "Saving…" : "Save Attendance"}
            </button>
          ) : null}
          {attendance.attendance_closed && canReopen ? null : (
            <button
              type="button"
              className={ui.btnSecondary}
              disabled={isPending || hasChanges}
              onClick={() => {
                startTransition(async () => {
                  const result = await closeTrainingSessionAttendanceAction(
                    sessionId
                  );
                  setFeedback(result);
                });
              }}
            >
              Close Training
            </button>
          )}
          {canReopen && attendance.attendance_closed ? (
            <button
              type="button"
              className={ui.btnSecondary}
              disabled={isPending}
              onClick={() => {
                startTransition(async () => {
                  const result = await reopenTrainingSessionAttendanceAction(
                    sessionId
                  );
                  setFeedback(result);
                });
              }}
            >
              Reopen Attendance
            </button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-content-subtle">
          Attendance is read-only for this session.
        </p>
      )}
    </div>
  );
}
