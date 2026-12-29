"use client";

import { useState, useTransition } from "react";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
import { previewCoachAssignmentAvailability } from "@/app/dashboard/coaches/_lib/coach-availability-actions";
import {
  assignTrainingSessionCoachAction,
  revokeTrainingSessionCoachAction,
} from "@/app/dashboard/training-sessions/_lib/actions";
import type {
  SessionCoachAssignmentRow,
  SessionCoachCandidate,
} from "@/app/dashboard/training-sessions/_lib/data";

type SessionCoachAssignmentsPanelProps = {
  sessionId: string;
  assignments: SessionCoachAssignmentRow[];
  candidates: SessionCoachCandidate[];
};

export function SessionCoachAssignmentsPanel({
  sessionId,
  assignments,
  candidates,
}: SessionCoachAssignmentsPanelProps) {
  const staff = useCoachTerminology();
  const [selectedProfileId, setSelectedProfileId] = useState(
    candidates[0]?.id ?? ""
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [isPending, startTransition] = useTransition();

  const active = assignments.filter((row) => !row.revoked_at);
  const history = assignments.filter((row) => row.revoked_at);

  function onAssign() {
    if (!selectedProfileId) {
      setError(`Select a ${staff.singularLower} profile to assign.`);
      return;
    }

    setError(null);
    setMessage(null);
    startTransition(async () => {
      if (!fingerprint) {
        const preview = await previewCoachAssignmentAvailability(
          sessionId,
          selectedProfileId
        );
        if (!preview.ok) {
          setError(preview.message);
          return;
        }
        const evaluation = preview.payload.evaluation as
          | { status?: string; fingerprint?: string; reasons?: Array<{ label?: string }> }
          | undefined;
        if (preview.payload.warning_required === true) {
          setFingerprint(evaluation?.fingerprint ?? null);
          setAcknowledged(false);
          setWarning(
            (evaluation?.reasons ?? [])
              .map((reason) => reason.label)
              .filter(Boolean)
              .join("; ") || "Review the availability warning before saving."
          );
          return;
        }
      } else if (!acknowledged) {
        setError("Acknowledge the availability warning before saving.");
        return;
      }

      const result = await assignTrainingSessionCoachAction(
        sessionId,
        selectedProfileId,
        fingerprint
      );
      if (!result.ok) {
        if (result.code === "availability_warning") {
          setFingerprint(result.fingerprint ?? null);
          setAcknowledged(false);
          setWarning(
            (result.reasons ?? [])
              .map((reason) => reason.label)
              .filter(Boolean)
              .join("; ") || result.message
          );
          setError(result.stale ? result.message : null);
          return;
        }
        setError(result.message);
        return;
      }
      setFingerprint(null);
      setAcknowledged(false);
      setWarning(null);
      setMessage(result.message);
    });
  }

  function onRevoke(assignmentId: string) {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await revokeTrainingSessionCoachAction(
        sessionId,
        assignmentId
      );
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMessage(result.message);
    });
  }

  return (
    <div className="space-y-5">
      {error ? <ModuleAlert tone="danger">{error}</ModuleAlert> : null}
      {message ? <ModuleAlert tone="success">{message}</ModuleAlert> : null}
      {warning ? (
        <ModuleAlert tone="warning">
          <p>{warning}</p>
          <label className="mt-2 flex items-center gap-2">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            I reviewed this availability warning and still want to assign the coach.
          </label>
        </ModuleAlert>
      ) : null}

      <div className="space-y-3">
        <p className="text-sm font-semibold text-heading">Active {staff.pluralLower}</p>
        {active.length === 0 ? (
          <p className="text-sm text-content-muted">
            No active {staff.singularLower} assignments on this session.
          </p>
        ) : (
          <ul className="space-y-2">
            {active.map((row) => (
              <li
                key={row.id}
                className="flex flex-col gap-2 rounded-2xl border border-panel p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-medium text-heading">
                    {row.full_name || staff.singular}
                  </p>
                  <p className="text-xs text-content-subtle">{row.email || "—"}</p>
                </div>
                <button
                  type="button"
                  className={ui.btnSecondary}
                  disabled={isPending}
                  onClick={() => onRevoke(row.id)}
                >
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <p className="text-sm font-semibold text-heading">Add {staff.singularLower}</p>
        {candidates.length === 0 ? (
          <p className="text-sm text-content-muted">
            No available same-club {staff.singularLower} profiles to assign.
          </p>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row">
            <select
              className={ui.input}
              value={selectedProfileId}
              onChange={(event) => {
                setSelectedProfileId(event.target.value);
                setFingerprint(null);
                setWarning(null);
                setAcknowledged(false);
              }}
              disabled={isPending}
            >
              {candidates.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.full_name || coach.email || coach.id}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={ui.btnPrimary}
              disabled={isPending || !selectedProfileId}
              onClick={onAssign}
            >
              Assign
            </button>
          </div>
        )}
      </div>

      {history.length > 0 ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-heading">Assignment history</p>
          <ul className="space-y-2 text-sm text-content-muted">
            {history.map((row) => (
              <li key={row.id}>
                {row.full_name || staff.singular} · revoked{" "}
                {row.revoked_at
                  ? new Date(row.revoked_at).toLocaleString("hr-HR", {
                      timeZone: "Europe/Zagreb",
                    })
                  : "—"}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
