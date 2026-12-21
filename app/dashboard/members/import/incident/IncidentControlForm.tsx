"use client";

import { useState } from "react";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import { setMemberImportEmergencyStop } from "@/app/dashboard/members/import/_lib/incident-actions";
import { INCIDENT_CONTROL_CONFIRMATION } from "@/app/dashboard/members/import/_lib/incident-control";

export function IncidentControlForm({
  stopped,
  legacyBlocked,
}: {
  stopped: boolean;
  legacyBlocked: boolean;
}) {
  const [note, setNote] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [currentStopped, setCurrentStopped] = useState(stopped);

  async function submit(nextStopped: boolean) {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await setMemberImportEmergencyStop({
        stopped: nextStopped,
        note,
        confirmation,
      });
      if (result.ok === false) {
        setMessage(result.message);
        return;
      }
      setCurrentStopped(result.stopped);
      setConfirmation("");
      setMessage(
        result.stopped
          ? "New imports are stopped."
          : "Authorized club managers can import. This did not start an import."
      );
    } finally {
      setBusy(false);
    }
  }

  const ready =
    !busy &&
    note.trim().length >= 8 &&
    confirmation.trim() === INCIDENT_CONTROL_CONFIRMATION;

  return (
    <div className="flex flex-col gap-5">
      <ModuleAlert tone={currentStopped ? "warning" : "success"}>
        {currentStopped
          ? "New member imports are stopped."
          : "New member imports are available to authorized club managers."}
      </ModuleAlert>
      {legacyBlocked ? (
        <ModuleAlert tone="warning">
          A legacy import flag is still on. Allowing imports here will not open
          that path.
        </ModuleAlert>
      ) : null}
      <label className="block text-sm text-content">
        <span className="font-semibold text-heading">Reason</span>
        <textarea
          className={`${ui.input} mt-2`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={200}
        />
      </label>
      <label className="block text-sm text-content">
        <span className="font-semibold text-heading">Confirmation</span>
        <span className="mt-1 block text-content-muted">
          Type {INCIDENT_CONTROL_CONFIRMATION}. This page never runs an import.
        </span>
        <input
          className={`${ui.input} mt-2`}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          autoComplete="off"
        />
      </label>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={ui.btnPrimary}
          disabled={!ready || currentStopped}
          onClick={ready && !currentStopped ? () => void submit(true) : undefined}
        >
          Stop new imports
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          disabled={!ready || !currentStopped}
          onClick={ready && currentStopped ? () => void submit(false) : undefined}
        >
          Allow manager imports
        </button>
      </div>
      {message ? <p className="text-sm leading-6 text-content">{message}</p> : null}
    </div>
  );
}
