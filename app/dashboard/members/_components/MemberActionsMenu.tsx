"use client";

import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EllipsisVerticalIcon } from "@heroicons/react/24/outline";

import { MemberAssignCoachAction } from "@/app/dashboard/members/_components/MemberAssignCoachAction";

type MemberActionsMenuProps = {
  memberId: number;
  memberName: string;
};

type MenuPosition = {
  top: number;
  left: number;
};

export function MemberActionsMenu({
  memberId,
  memberName,
}: MemberActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const wasOpenRef = useRef(false);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }

    function placeMenu() {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger) {
        return;
      }

      const rect = trigger.getBoundingClientRect();
      const menuHeight = menu?.offsetHeight ?? 168;
      const menuWidth = menu?.offsetWidth ?? 176;
      const gap = 8;
      const below = rect.bottom + gap;
      const fitsBelow = below + menuHeight <= window.innerHeight - 8;
      const top = fitsBelow
        ? below
        : Math.max(8, rect.top - gap - menuHeight);
      const left = Math.min(
        Math.max(8, rect.right - menuWidth),
        window.innerWidth - menuWidth - 8
      );

      setPosition({ top, left });
    }

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      if (target instanceof Element && target.closest('[role="dialog"]')) {
        return;
      }
      setOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    placeMenu();
    window.addEventListener("resize", placeMenu);
    window.addEventListener("scroll", placeMenu, true);
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("resize", placeMenu);
      window.removeEventListener("scroll", placeMenu, true);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      triggerRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open]);

  const menu =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={`Actions for ${memberName}`}
            className="fixed z-40 min-w-[11rem] rounded-2xl border border-panel bg-surface-overlay p-1 shadow-panel"
            style={{
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
            }}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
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
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={rootRef}
      className="relative inline-flex"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <button
        ref={triggerRef}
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
      {menu}
    </div>
  );
}
