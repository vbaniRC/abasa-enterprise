"use client";

import { useState, useTransition } from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { updateTrainingSessionNotesAction } from "@/app/dashboard/training-sessions/_lib/actions";
import type { TrainingSessionActionResult } from "@/app/dashboard/training-sessions/_lib/types";

type SessionNotesFormProps = {
  sessionId: string;
  initialNotes: string | null;
};

export function SessionNotesForm({
  sessionId,
  initialNotes,
}: SessionNotesFormProps) {
  const [notes, setNotes] = useState(initialNotes ?? "");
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
    formData.set("notes", notes);

    startTransition(async () => {
      const result = await updateTrainingSessionNotesAction(
        sessionId,
        { ok: false, message: "" },
        formData
      );
      setFeedback(result);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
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
        <label className={ui.label} htmlFor="session-notes">
          Session notes
        </label>
        <textarea
          id="session-notes"
          name="notes"
          className={ui.input}
          rows={4}
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value);
            setFeedback(null);
          }}
          disabled={isPending}
          placeholder="Operational note for this occurrence. Do not store sensitive medical information."
        />
      </div>

      <button type="submit" className={ui.btnSecondary} disabled={isPending}>
        {isPending ? "Saving…" : "Save notes"}
      </button>
    </form>
  );
}
