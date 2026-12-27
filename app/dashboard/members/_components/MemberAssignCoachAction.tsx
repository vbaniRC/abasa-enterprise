"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  assignMemberAsCoach,
  getMemberCoachLinkState,
} from "@/app/dashboard/coaches/_lib/coach-identity-actions";

export function MemberAssignCoachAction({
  memberId,
  memberName,
  onDone,
}: {
  memberId: number;
  memberName: string;
  onDone?: () => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [linkedCoachId, setLinkedCoachId] = useState<string | null>(null);
  const [linkedCoachName, setLinkedCoachName] = useState<string | null>(null);
  const [unlinkedCoaches, setUnlinkedCoaches] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [existingCoachId, setExistingCoachId] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [identityReady, setIdentityReady] = useState(false);

  async function openDialog() {
    setLoading(true);
    setMessage(null);
    const state = await getMemberCoachLinkState(memberId);
    setLoading(false);

    if (state.ok === false) {
      setMessage(state.message);
      setOpen(true);
      return;
    }

    setLinkedCoachId(state.linkedCoachId);
    setLinkedCoachName(state.linkedCoachName);
    setUnlinkedCoaches(state.unlinkedCoaches);
    setCanWrite(state.canWrite && state.identityReady);
    setIdentityReady(state.identityReady);
    setOpen(true);
  }

  async function confirmAssign() {
    setLoading(true);
    const result = await assignMemberAsCoach({
      memberId,
      existingCoachId: existingCoachId || undefined,
    });
    setLoading(false);
    setMessage(result.message);
    if (result.ok && result.coachId) {
      setLinkedCoachId(result.coachId);
      router.refresh();
    }
  }

  function closeDialog() {
    setOpen(false);
    onDone?.();
  }

  useEffect(() => {
    if (!open) {
      return;
    }

    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) {
        return;
      }

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], select:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );

      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const focusInsideDialog =
        active instanceof Node && dialogRef.current.contains(active);

      if (!focusInsideDialog) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }

      if (event.shiftKey && (active === first || active === dialogRef.current)) {
        event.preventDefault();
        last.focus();
        return;
      }

      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      if (previous && document.contains(previous)) {
        previous.focus();
      } else {
        triggerRef.current?.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open || !dialogRef.current) {
      return;
    }

    const dialog = dialogRef.current;

    function restoreDialogFocus() {
      const active = document.activeElement;
      const focusInside =
        active instanceof Node && dialog.contains(active);
      const focusedControlDisabled =
        active instanceof HTMLButtonElement ||
        active instanceof HTMLSelectElement ||
        active instanceof HTMLInputElement
          ? active.disabled
          : false;

      if (focusInside && !focusedControlDisabled) {
        return;
      }

      const nextFocus =
        dialog.querySelector<HTMLElement>(
          'button:not([disabled]), a[href], select:not([disabled])'
        ) ?? dialog;
      nextFocus.focus();
    }

    restoreDialogFocus();
    const frame = window.requestAnimationFrame(restoreDialogFocus);
    return () => window.cancelAnimationFrame(frame);
  }, [open, loading, linkedCoachId, message]);

  const dialog =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center p-4"
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div
              className="absolute inset-0 bg-[rgb(2_6_23/0.72)]"
              aria-hidden="true"
            />
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              aria-describedby={descriptionId}
              tabIndex={-1}
              className="relative z-10 flex max-h-[min(90dvh,40rem)] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-panel bg-surface-overlay p-6 text-content shadow-panel outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <h2
                id={titleId}
                className="text-center text-lg font-semibold text-heading"
              >
                Assign as Coach
              </h2>
              <p className="mt-3 break-words text-center text-base font-semibold text-heading">
                {memberName}
              </p>
              <p
                id={descriptionId}
                className="mt-2 text-center text-sm leading-6 text-content-muted"
              >
                {memberName} stays a member. This creates or links a coach
                contact and does not grant login access.
              </p>

              <div className="mt-4 min-h-0 overflow-y-auto overflow-x-hidden">
                {!identityReady ? (
                  <p className="text-sm leading-6 text-content-muted">
                    Coach identity linking is being prepared and is not yet
                    available.
                  </p>
                ) : linkedCoachId ? (
                  <p className="break-words text-sm leading-6 text-content">
                    Already linked to {linkedCoachName || "a coach contact"}.
                  </p>
                ) : (
                  <label className="block text-sm leading-6 text-content">
                    Link an existing unlinked coach contact, or leave blank to
                    create a new contact from this member.
                    <select
                      className={`${ui.input} mt-2 max-w-full`}
                      value={existingCoachId}
                      disabled={loading}
                      onChange={(event) => setExistingCoachId(event.target.value)}
                    >
                      <option value="">Create a new coach contact</option>
                      {unlinkedCoaches.map((coach) => (
                        <option key={coach.id} value={coach.id}>
                          {coach.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {message ? (
                  <p className="mt-3 break-words text-sm leading-6 text-content-muted">
                    {message}
                  </p>
                ) : null}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  className={ui.btnSecondary}
                  onClick={closeDialog}
                >
                  Close
                </button>
                {linkedCoachId ? (
                  <a
                    href={`/dashboard/coaches/${linkedCoachId}`}
                    className={ui.btnPrimary}
                  >
                    Open coach profile
                  </a>
                ) : (
                  <button
                    type="button"
                    className={ui.btnPrimary}
                    disabled={!canWrite || loading}
                    onClick={() => void confirmAssign()}
                  >
                    Confirm
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="menuitem"
        className="block w-full rounded-xl px-3 py-2 text-left text-sm text-content transition hover:bg-panel-inset hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        onClick={(event) => {
          event.stopPropagation();
          void openDialog();
        }}
      >
        Assign as Coach
      </button>
      {dialog}
    </>
  );
}
