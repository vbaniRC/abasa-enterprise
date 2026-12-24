"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { deleteParentContact } from "@/app/dashboard/parents/_lib/parent-management-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";

type DeleteParentButtonProps = {
  parentId: number;
  parentName: string;
  linkedMemberCount: number;
  canWrite: boolean;
};

export function DeleteParentButton({
  parentId,
  parentName,
  linkedMemberCount,
  canWrite,
}: DeleteParentButtonProps) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(
    canWrite ? null : PARENT_MANAGEMENT_PREPARED_MESSAGE
  );
  const [isPending, startTransition] = useTransition();
  const blocked = linkedMemberCount > 0;

  function confirmDelete() {
    if (!canWrite || isPending || blocked) {
      return;
    }

    startTransition(() => {
      void deleteParentContact({ parentId })
        .then((result) => {
          setMessage(result.message);
          if (!result.ok) {
            return;
          }
          setOpen(false);
          router.push("/dashboard/parents");
          router.refresh();
        })
        .catch(() => {
          setMessage("Could not delete this parent. Refresh and try again.");
        });
    });
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        className="inline-flex items-center justify-center rounded-full border border-danger/25 px-5 py-3 text-sm font-semibold text-danger transition hover:bg-danger/10 disabled:opacity-60"
        disabled={!canWrite || isPending}
        onClick={() => setOpen(true)}
      >
        Delete parent
      </button>
      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
      {open ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onClick={() => {
            if (!isPending) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="w-full max-w-lg rounded-2xl border border-panel bg-surface-overlay p-6 shadow-panel"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={titleId} className="text-lg font-semibold text-heading">
              Delete {parentName}?
            </h2>
            <p className="mt-3 text-sm text-content">
              {blocked
                ? `This parent is linked to ${linkedMemberCount} member${linkedMemberCount === 1 ? "" : "s"}. Unlink those members first. Deleting a parent never deletes a member.`
                : "This removes the parent contact from this club. Linked members are not deleted. This cannot be undone."}
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                className={ui.btnSecondary}
                disabled={isPending}
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-center rounded-full border border-danger/25 px-5 py-3 text-sm font-semibold text-danger transition hover:bg-danger/10 disabled:opacity-60"
                disabled={!canWrite || isPending || blocked}
                onClick={confirmDelete}
              >
                {isPending ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
