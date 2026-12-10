"use client";

import { useState, useTransition } from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { prepareTrainingSessionRosterAction } from "@/app/dashboard/training-sessions/_lib/actions";
import type { TrainingSessionActionResult } from "@/app/dashboard/training-sessions/_lib/types";

type PrepareRosterButtonProps = {
  sessionId: string;
};

export function PrepareRosterButton({ sessionId }: PrepareRosterButtonProps) {
  const [feedback, setFeedback] = useState<TrainingSessionActionResult | null>(
    null
  );
  const [isPending, startTransition] = useTransition();

  function handlePrepare() {
    if (isPending) {
      return;
    }

    startTransition(async () => {
      const result = await prepareTrainingSessionRosterAction(sessionId);
      setFeedback(result);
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

      <button
        type="button"
        className={ui.btnPrimary}
        onClick={handlePrepare}
        disabled={isPending}
      >
        {isPending ? "Preparing…" : "Prepare roster"}
      </button>
    </div>
  );
}
