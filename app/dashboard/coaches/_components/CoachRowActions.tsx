"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { setCoachContactActive } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { COACH_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/coaches/_lib/coach-management-gate";

type CoachRowActionsProps = {
  coachId: string;
  coachName: string;
  active: boolean;
  canWrite: boolean;
  showView?: boolean;
};

export function CoachRowActions({
  coachId,
  coachName,
  active,
  canWrite,
  showView = true,
}: CoachRowActionsProps) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nextActive = !active;
  const actionLabel = active ? "Deactivate" : "Activate";

  async function confirmStatus() {
    if (!canWrite || busy) {
      setMessage(COACH_MANAGEMENT_PREPARED_MESSAGE);
      return;
    }

    setBusy(true);
    try {
      const result = await setCoachContactActive({
        coachId,
        active: nextActive,
      });
      setMessage(result.message);
      if (!result.ok) {
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setMessage("Could not update this coach.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-3">
        {showView ? (
          <Link href={`/dashboard/coaches/${coachId}`} className={ui.link}>
            View / Edit
          </Link>
        ) : null}
        <button
          type="button"
          className={ui.link}
          onClick={() => {
            setMessage(canWrite ? null : COACH_MANAGEMENT_PREPARED_MESSAGE);
            setOpen(true);
          }}
        >
          {actionLabel}
        </button>
      </div>
      {message && !open ? (
        <p className="text-sm text-content-muted">{message}</p>
      ) : null}
      {open ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={() => {
            if (!busy) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="w-full max-w-lg rounded-2xl border border-panel bg-surface-overlay p-6 shadow-panel"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={titleId} className="text-xl font-semibold text-heading">
              {actionLabel} {coachName}?
            </h2>
            <p className="mt-3 text-sm leading-6 text-content-muted">
              {active
                ? `${coachName} will be marked inactive in this club directory. Login access, training assignments, and compensation records stay unchanged.`
                : `${coachName} will be marked active in this club directory.`}
            </p>
            {message ? (
              <p className="mt-3 text-sm text-danger" role="alert">
                {message}
              </p>
            ) : null}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                className={ui.btnSecondary}
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={ui.btnPrimary}
                disabled={busy || !canWrite}
                onClick={() => void confirmStatus()}
              >
                {busy ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
