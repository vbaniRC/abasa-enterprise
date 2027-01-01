"use client";

import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EllipsisVerticalIcon } from "@heroicons/react/24/outline";

import { composeFromMemberHref } from "@/app/dashboard/communications/_lib/emailing-navigation";
import { MemberAssignCoachAction } from "@/app/dashboard/members/_components/MemberAssignCoachAction";

type MemberActionsMenuProps = {
  memberId: number;
  memberName: string;
};

type MenuPosition = {
  top: number;
  left: number;
};

function menuItems(menu: HTMLDivElement | null) {
  return Array.from(
    menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
  );
}

function targetCanReceiveFocus(target: EventTarget | null) {
  if (!(target instanceof Element)) {
    return false;
  }

  return Boolean(
    target.closest(
      'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'
    )
  );
}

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
  const restoreFocusRef = useRef(true);

  function closeMenu(restoreFocus: boolean) {
    restoreFocusRef.current = restoreFocus;
    setOpen(false);
  }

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
      const menuHeight = menu?.offsetHeight ?? 210;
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
      closeMenu(!targetCanReceiveFocus(event.target));
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (document.querySelector('[role="dialog"]')) {
        return;
      }

      const items = menuItems(menuRef.current);
      const activeIndex = items.findIndex(
        (item) => item === document.activeElement
      );

      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
        return;
      }

      if (items.length === 0) {
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const nextIndex =
          activeIndex < 0
            ? event.key === "ArrowDown"
              ? 0
              : items.length - 1
            : (activeIndex + delta + items.length) % items.length;
        items[nextIndex]?.focus();
        return;
      }

      if (event.key === "Home") {
        event.preventDefault();
        items[0]?.focus();
        return;
      }

      if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1]?.focus();
        return;
      }

      if (event.key === "Tab") {
        event.preventDefault();
        const delta = event.shiftKey ? -1 : 1;
        const nextIndex =
          activeIndex < 0
            ? 0
            : (activeIndex + delta + items.length) % items.length;
        items[nextIndex]?.focus();
      }
    }

    placeMenu();
    menuItems(menuRef.current)[0]?.focus();
    window.addEventListener("resize", placeMenu);
    window.addEventListener("scroll", placeMenu, true);
    document.addEventListener("mousedown", handlePointerDown);
    // Capture so portaled menu keys are handled before ancestor keydown guards.
    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      window.removeEventListener("resize", placeMenu);
      window.removeEventListener("scroll", placeMenu, true);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  useEffect(() => {
    if (wasOpenRef.current && !open && restoreFocusRef.current) {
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
              className="block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              onClick={() => closeMenu(true)}
            >
              Edit member
            </Link>
            <Link
              role="menuitem"
              href={composeFromMemberHref(memberId)}
              className="block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              onClick={() => closeMenu(true)}
            >
              Send Email
            </Link>
            <Link
              role="menuitem"
              href={`/dashboard/payments/member/${memberId}`}
              className="block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              onClick={() => closeMenu(true)}
            >
              Payments
            </Link>
            <Link
              role="menuitem"
              href={`/dashboard/notifications/member/${memberId}`}
              className="block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              onClick={() => closeMenu(true)}
            >
              Notifications
            </Link>
            <MemberAssignCoachAction
              memberId={memberId}
              memberName={memberName}
              onDone={() => closeMenu(true)}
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
          if (open) {
            closeMenu(true);
            return;
          }
          restoreFocusRef.current = true;
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            restoreFocusRef.current = true;
            setOpen(true);
          }
        }}
      >
        <EllipsisVerticalIcon className="h-5 w-5" aria-hidden="true" />
      </button>
      {menu}
    </div>
  );
}
