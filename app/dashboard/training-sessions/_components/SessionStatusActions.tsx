"use client";

import { useState, useTransition } from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  cancelTrainingSessionAction,
  reactivateTrainingSessionAction,
} from "@/app/dashboard/training-sessions/_lib/actions";
import type {
  TrainingSessionActionResult,
  TrainingSessionStatus,
} from "@/app/dashboard/training-sessions/_lib/types";

type SessionStatusActionsProps = {
  sessionId: string;
  status: TrainingSessionStatus;
};

export function SessionStatusActions({
  sessionId,
  status,
}: SessionStatusActionsProps) {
  const [currentStatus, setCurrentStatus] = useState(status);
  const [feedback, setFeedback] = useState<TrainingSessionActionResult | null>(
    null
  );
  const [isPending, startTransition] = useTransition();

  function handleCancel() {
    if (isPending) {
      return;
    }

    startTransition(async () => {
      const result = await cancelTrainingSessionAction(sessionId);
      setFeedback(result);
      if (result.ok) {
        setCurrentStatus("cancelled");
      }
    });
  }

  function handleReactivate() {
    if (isPending) {
      return;
    }

    startTransition(async () => {
      const result = await reactivateTrainingSessionAction(sessionId);
      setFeedback(result);
      if (result.ok) {
        setCurrentStatus("scheduled");
      }
    });
  }

  return (
    <div className="space-y-4">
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

      <p className="text-sm text-content-muted">
        Cancellation preserves the historical session. It does not delete the
        row or create attendance records.
      </p>

      {currentStatus === "scheduled" ? (
        <button
          type="button"
          className={ui.btnDanger}
          onClick={handleCancel}
          disabled={isPending}
        >
          {isPending ? "Cancelling…" : "Cancel session"}
        </button>
      ) : (
        <button
          type="button"
          className={ui.btnPrimary}
          onClick={handleReactivate}
          disabled={isPending}
        >
          {isPending ? "Reactivating…" : "Reactivate session"}
        </button>
      )}
    </div>
  );
}
