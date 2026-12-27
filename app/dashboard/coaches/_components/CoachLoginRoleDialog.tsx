"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

import { ui } from "@/app/dashboard/_components/ModuleShell";

export function CoachLoginRoleDialog({
  open,
  personName,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  personName: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (busy) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        onCancel();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) {
        return;
      }

      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
      }
    };
  }, [open, busy, onCancel]);

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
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
        className="relative z-10 w-full max-w-lg rounded-3xl border border-panel bg-surface-overlay p-6 text-content shadow-panel outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        <h2
          id={titleId}
          className="text-center text-lg font-semibold text-heading"
        >
          Change Login Role to Coach
        </h2>
        <p className="mt-3 break-words text-center text-base font-semibold text-heading">
          {personName}
        </p>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
              Current role
            </dt>
            <dd className="mt-1 font-semibold text-heading">Member</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-[0.2em] text-content-faint">
              New role
            </dt>
            <dd className="mt-1 font-semibold text-heading">Coach</dd>
          </div>
        </dl>
        <p
          id={descriptionId}
          className="mt-4 text-sm leading-6 text-content-muted"
        >
          The existing Member and Coach records stay linked. Coach access
          remains enabled. This changes only the primary login role.
        </p>
        {error ? (
          <p className="mt-3 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            className={ui.btnSecondary}
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Saving…" : "Confirm role change"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
