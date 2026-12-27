"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { EllipsisVerticalIcon } from "@heroicons/react/24/outline";

import { MemberAssignCoachAction } from "@/app/dashboard/members/_components/MemberAssignCoachAction";

type MemberActionsMenuProps = {
  memberId: number;
  memberName: string;
};

export function MemberActionsMenu({
  memberId,
  memberName,
}: MemberActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative inline-flex"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-panel text-content-muted transition hover:border-panel-strong hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        aria-label={`Actions for ${memberName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
      >
        <EllipsisVerticalIcon className="h-5 w-5" aria-hidden="true" />
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={`Actions for ${memberName}`}
          className="absolute right-0 z-20 mt-2 min-w-[11rem] rounded-2xl border border-panel bg-panel p-1 shadow-panel"
        >
          <Link
            role="menuitem"
            href={`/dashboard/members/${memberId}/edit`}
            className="block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading"
            onClick={() => setOpen(false)}
          >
            Edit member
          </Link>
          <Link
            role="menuitem"
            href={`/dashboard/payments/member/${memberId}`}
            className="block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading"
            onClick={() => setOpen(false)}
          >
            Payments
          </Link>
          <Link
            role="menuitem"
            href={`/dashboard/notifications/member/${memberId}`}
            className="block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading"
            onClick={() => setOpen(false)}
          >
            Notifications
          </Link>
          <MemberAssignCoachAction
            memberId={memberId}
            memberName={memberName}
            onDone={() => setOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
