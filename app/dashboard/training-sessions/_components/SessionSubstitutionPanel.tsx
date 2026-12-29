"use client";

import { useMemo, useState, useTransition } from "react";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
import { previewSubstituteAvailability } from "@/app/dashboard/coaches/_lib/coach-availability-actions";
import {
  assignTrainingSessionSubstituteAction,
  cancelTrainingSessionSubstituteAction,
} from "@/app/dashboard/training-sessions/_lib/actions";
import {
  effectiveCoachLabel,
  originalCoachLabel,
  type SessionSubstituteCandidate,
  type SessionSubstitutionState,
} from "@/app/dashboard/training-sessions/_lib/substitutions";

type SessionSubstitutionPanelProps = {
  sessionId: string;
  sessionLabel: string;
  state: SessionSubstitutionState;
  candidates: SessionSubstituteCandidate[];
};

function formatWhen(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("hr-HR", { timeZone: "Europe/Zagreb" });
}

export function SessionSubstitutionPanel({
  sessionId,
  sessionLabel,
  state,
  candidates,
}: SessionSubstitutionPanelProps) {
  const staff = useCoachTerminology();
  const originalOptions = state.assigned;
  const [originalCoachId, setOriginalCoachId] = useState(
    originalOptions[0]?.coach_id ?? ""
  );
  const [substituteCoachId, setSubstituteCoachId] = useState("");
  const [coachQuery, setCoachQuery] = useState("");
  const [reason, setReason] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [isPending, startTransition] = useTransition();

  const filteredCandidates = useMemo(() => {
    const query = coachQuery.trim().toLowerCase();
    return candidates.filter((coach) => {
      if (coach.id === originalCoachId) return false;
      if (!query) return true;
      return coach.name.toLowerCase().includes(query);
    });
  }, [candidates, coachQuery, originalCoachId]);

  const canChange = state.can_manage && !state.started && !state.blocked_reason;

  function onAssign() {
    if (!originalCoachId || !substituteCoachId) {
      setError(`Select the original ${staff.singularLower} and the substitute ${staff.singularLower}.`);
      return;
    }
    if (!confirmed) {
      setError("Confirm the substitution before assigning.");
      return;
    }
    setError(null);
    setMessage(null);
    startTransition(async () => {
      if (!fingerprint) {
        const preview = await previewSubstituteAvailability(
          sessionId,
          substituteCoachId
        );
        if (!preview.ok) {
          setError(preview.message);
          return;
        }
        const evaluation = preview.payload.evaluation as
          | { fingerprint?: string; reasons?: Array<{ label?: string }> }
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

      const result = await assignTrainingSessionSubstituteAction(
        sessionId,
        originalCoachId,
        substituteCoachId,
        reason,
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
      setConfirmed(false);
      setReason("");
    });
  }

  function onCancel() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await cancelTrainingSessionSubstituteAction(
        sessionId,
        cancelReason
      );
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setMessage(result.message);
      setCancelReason("");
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
            I reviewed this availability warning and still want to assign the substitute.
          </label>
        </ModuleAlert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
            {staff.original}
          </p>
          <p className="mt-1 text-sm text-heading">{originalCoachLabel(state)}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-subtle">
            {staff.effective}
          </p>
          <p className="mt-1 text-sm text-heading">{effectiveCoachLabel(state)}</p>
        </div>
      </div>

      {state.active ? (
        <p className="inline-flex rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-heading">
          Substitute assigned
        </p>
      ) : (
        <p className="text-sm text-content-muted">No active substitution.</p>
      )}

      {state.blocked_reason ? (
        <ModuleAlert tone="danger">{state.blocked_reason}</ModuleAlert>
      ) : null}

      {canChange && !state.active ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-heading">Assign Substitute</p>
          <p className="text-sm text-content-muted">{sessionLabel}</p>
          <label className={ui.label}>
            Original {staff.singularLower}
            <select
              className={ui.input}
              value={originalCoachId}
              onChange={(event) => {
                setOriginalCoachId(event.target.value);
                setFingerprint(null);
                setWarning(null);
                setAcknowledged(false);
              }}
              disabled={isPending}
            >
              {originalOptions.map((coach) => (
                <option key={coach.coach_id} value={coach.coach_id}>
                  {coach.coach_name}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            Find substitute {staff.singularLower}
            <input
              className={ui.input}
              value={coachQuery}
              onChange={(event) => setCoachQuery(event.target.value)}
              disabled={isPending}
              placeholder={staff.search}
            />
          </label>
          <label className={ui.label}>
            Substitute {staff.singularLower}
            <select
              className={ui.input}
              value={substituteCoachId}
              onChange={(event) => {
                setSubstituteCoachId(event.target.value);
                setFingerprint(null);
                setWarning(null);
                setAcknowledged(false);
              }}
              disabled={isPending}
            >
              <option value="">Select a substitute</option>
              {filteredCandidates.map((coach) => (
                <option key={coach.id} value={coach.id}>
                  {coach.name}
                </option>
              ))}
            </select>
          </label>
          <label className={ui.label}>
            Reason
            <textarea
              className={ui.input}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={isPending}
              rows={3}
            />
          </label>
          <label className="flex items-start gap-2 text-sm text-content">
            <input
              type="checkbox"
              className="mt-1"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              disabled={isPending}
            />
            <span>
              Confirm that the substitute becomes the effective {staff.singularLower} and the
              original assignment stays in history.
            </span>
          </label>
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={isPending || !originalCoachId || !substituteCoachId}
            onClick={onAssign}
          >
            Assign Substitute
          </button>
        </div>
      ) : null}

      {canChange && state.active ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-heading">Cancel Substitution</p>
          <p className="text-sm text-content-muted">
            {state.active.substitute_coach_name} is covering for{" "}
            {state.active.original_coach_name}. Reason: {state.active.reason}
          </p>
          <label className={ui.label}>
            Cancellation reason
            <textarea
              className={ui.input}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              disabled={isPending}
              rows={3}
            />
          </label>
          <button
            type="button"
            className={ui.btnSecondary}
            disabled={isPending}
            onClick={onCancel}
          >
            Cancel Substitution
          </button>
        </div>
      ) : null}

      {state.history.length > 0 ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-heading">Substitution History</p>
          <ul className="space-y-2 text-sm text-content-muted">
            {state.history.map((row) => (
              <li key={row.id} className="rounded-2xl border border-panel p-3">
                <p className="font-medium text-heading">
                  {row.original_coach_name} → {row.substitute_coach_name}
                </p>
                <p>
                  {row.status} · {formatWhen(row.created_at)}
                </p>
                <p>Reason: {row.reason}</p>
                {row.cancellation_reason ? (
                  <p>Cancellation: {row.cancellation_reason}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {state.audit.length > 0 ? (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-heading">Substitution audit</p>
          <ul className="space-y-2 text-sm text-content-muted">
            {state.audit.map((row) => (
              <li key={row.id}>
                {row.action} · {row.original_coach_name} → {row.substitute_coach_name}{" "}
                · {row.actor_name || "Manager"} · {formatWhen(row.created_at)}
                {row.reason ? ` · ${row.reason}` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
