"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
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
  const staff = useCoachTerminology();
  const router = useRouter();
  const titleId = useId();
  const deleteTitleId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const statusDialogRef = useRef<HTMLDivElement>(null);
  const deleteDialogRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteMessage, setDeleteMessage] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<string[]>([]);
  const [deleteAllowed, setDeleteAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const nextActive = !active;
  const actionLabel = active ? "Deactivate" : "Activate";
  const dialogWasOpenRef = useRef(false);
  const [actionsVisible, setActionsVisible] = useState(true);

  useEffect(() => {
    if (open) {
      dialogWasOpenRef.current = true;
      statusDialogRef.current?.focus();
      return;
    }
    if (deleteOpen) {
      dialogWasOpenRef.current = true;
      deleteDialogRef.current?.focus();
      return;
    }
    if (dialogWasOpenRef.current) {
      dialogWasOpenRef.current = false;
      const triggers = Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          `[data-coach-actions="${coachId}"] button[aria-haspopup="menu"]`
        )
      );
      triggers.find((trigger) => trigger.getClientRects().length > 0)?.focus();
    }
  }, [open, deleteOpen, coachId]);

  useEffect(() => {
    function updateVisibility() {
      const root = rootRef.current;
      setActionsVisible(Boolean(root && root.getClientRects().length > 0));
    }

    updateVisibility();
    window.addEventListener("resize", updateVisibility);
    return () => window.removeEventListener("resize", updateVisibility);
  }, []);

  useEffect(() => {
    if (!open && !deleteOpen) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || busy) {
        return;
      }
      event.preventDefault();
      setOpen(false);
      setDeleteOpen(false);
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, deleteOpen, busy]);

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
    <div
      ref={rootRef}
      data-coach-actions={coachId}
      className="flex flex-col items-start gap-2"
    >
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
          data-opens-dialog=""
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
            data-opens-dialog=""
            className={`${coachMenuItemClassName} text-danger hover:text-danger`}
            onClick={() => {
              void openDelete();
            }}
          >
            {staff.deleteAction}
          </button>
        ) : null}
      </CoachOverlayMenu>
      {message && !open && !deleteOpen ? (
        actionsVisible ? (
          <p className="text-sm text-content-muted">{message}</p>
        ) : typeof document !== "undefined" ? (
          createPortal(
            <p
              role="status"
              className="fixed bottom-4 left-1/2 z-30 w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border border-panel bg-surface-overlay px-4 py-3 text-sm text-content shadow-panel"
            >
              {message}
            </p>,
            document.body
          )
        ) : null
      ) : null}
      {open && typeof document !== "undefined"
        ? createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={() => {
            if (!busy) setOpen(false);
          }}
        >
          <div
            ref={statusDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className="w-full max-w-lg rounded-2xl border border-panel bg-surface-overlay p-6 shadow-panel outline-none"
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
        </div>,
        document.body
      ) : null}
      {deleteOpen && typeof document !== "undefined"
        ? createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={() => {
            if (!busy) setDeleteOpen(false);
          }}
        >
          <div
            ref={deleteDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={deleteTitleId}
            tabIndex={-1}
            className="w-full max-w-lg rounded-2xl border border-panel bg-surface-overlay p-6 shadow-panel outline-none"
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
        </div>,
        document.body
      ) : null}
    </div>
  );
}
