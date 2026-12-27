"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  CoachOverlayMenu,
  coachMenuItemClassName,
} from "@/app/dashboard/coaches/_components/CoachOverlayMenu";
import {
  deleteCoachContact,
  getCoachDeletePreview,
} from "@/app/dashboard/coaches/_lib/coach-delete-actions";
import { setCoachContactActive } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { COACH_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/coaches/_lib/coach-management-gate";

type CoachRowActionsProps = {
  coachId: string;
  coachName: string;
  active: boolean;
  canWrite: boolean;
  canDelete?: boolean;
  showView?: boolean;
};

export function CoachRowActions({
  coachId,
  coachName,
  active,
  canWrite,
  canDelete = false,
  showView = true,
}: CoachRowActionsProps) {
  const router = useRouter();
  const titleId = useId();
  const deleteTitleId = useId();
  const [open, setOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteMessage, setDeleteMessage] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [deleteAllowed, setDeleteAllowed] = useState(false);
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

  async function openDelete() {
    setDeleteMessage(null);
    setBlockers([]);
    setDeleteAllowed(false);
    setDeleteOpen(true);
    const preview = await getCoachDeletePreview(coachId);
    if (preview.ok === false) {
      setDeleteMessage(preview.message);
      return;
    }
    setBlockers(preview.blockers);
    setDeleteAllowed(preview.canDelete && canDelete);
    if (!preview.canDelete) {
      setDeleteMessage(
        "Permanent deletion is blocked until the listed dependencies are resolved."
      );
    }
  }

  async function confirmDelete() {
    if (!canDelete || busy || !deleteAllowed) {
      return;
    }

    setBusy(true);
    try {
      const result = await deleteCoachContact({
        coachId,
        confirmed: true,
      });
      setDeleteMessage(result.message);
      if (result.ok === false) {
        setBlockers(result.blockers ?? blockers);
        setDeleteAllowed(false);
        return;
      }
      setDeleteOpen(false);
      router.push("/dashboard/coaches");
      router.refresh();
    } catch {
      setDeleteMessage("Could not delete this coach. Related records were left unchanged.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <CoachOverlayMenu
        label={`Actions for ${coachName}`}
        buttonClassName={ui.btnSecondary}
        buttonContent="Actions"
      >
        {showView ? (
          <Link
            role="menuitem"
            href={`/dashboard/coaches/${coachId}`}
            className={coachMenuItemClassName}
          >
            View / Edit
          </Link>
        ) : null}
        <button
          type="button"
          role="menuitem"
          className={coachMenuItemClassName}
          onClick={() => {
            setMessage(canWrite ? null : COACH_MANAGEMENT_PREPARED_MESSAGE);
            setOpen(true);
          }}
        >
          {actionLabel}
        </button>
        {canDelete ? (
          <button
            type="button"
            role="menuitem"
            className={`${coachMenuItemClassName} text-danger hover:text-danger`}
            onClick={() => {
              void openDelete();
            }}
          >
            Delete Coach
          </button>
        ) : null}
      </CoachOverlayMenu>
      {message && !open ? (
        <p className="text-sm text-content-muted">{message}</p>
      ) : null}
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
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
      {deleteOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={() => {
            if (!busy) setDeleteOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={deleteTitleId}
            className="w-full max-w-lg rounded-2xl border border-panel bg-surface-overlay p-6 shadow-panel"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={deleteTitleId} className="text-xl font-semibold text-heading">
              Delete {coachName}?
            </h2>
            <p className="mt-3 text-sm leading-6 text-content-muted">
              This permanently deletes the coach contact for {coachName}. This
              cannot be undone. The member record, Auth account, profile,
              training history, attendance, and financial records stay in place.
            </p>
            {blockers.length > 0 ? (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-danger">
                {blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            ) : null}
            {deleteMessage ? (
              <p className="mt-3 text-sm text-danger" role="alert">
                {deleteMessage}
              </p>
            ) : null}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                className={ui.btnSecondary}
                disabled={busy}
                onClick={() => setDeleteOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={ui.btnDanger}
                disabled={busy || !canDelete || !deleteAllowed}
                onClick={() => void confirmDelete()}
              >
                {busy ? "Deleting…" : "Permanently Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
