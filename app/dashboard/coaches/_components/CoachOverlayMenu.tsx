"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

type MenuPosition = {
  top: number;
  left: number;
};

function menuItems(menu: HTMLDivElement | null) {
  return Array.from(
    menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
  ).filter(
    (item) =>
      !item.hasAttribute("disabled") &&
      item.getAttribute("aria-disabled") !== "true"
  );
}

function triggerIsVisible(trigger: HTMLButtonElement | null) {
  return Boolean(trigger && trigger.getClientRects().length > 0);
}

function visibleDialogOpen() {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"]')
  ).some((dialog) => dialog.getClientRects().length > 0);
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

export function CoachOverlayMenu({
  label,
  buttonClassName,
  buttonContent,
  menuClassName,
  children,
}: {
  label: string;
  buttonClassName: string;
  buttonContent: ReactNode;
  menuClassName?: string;
  children: ReactNode;
}) {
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

      if (!triggerIsVisible(trigger)) {
        closeMenu(false);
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
      const preferredLeft =
        rect.left + menuWidth <= window.innerWidth - 8
          ? rect.left
          : rect.right - menuWidth;
      const left = Math.min(
        Math.max(8, preferredLeft),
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
      if (visibleDialogOpen()) {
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
            aria-label={label}
            className={`fixed z-40 rounded-2xl border border-panel bg-surface-overlay p-1 shadow-panel ${menuClassName ?? "w-48"}`}
            style={{
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
            }}
            onClick={(event) => {
              event.stopPropagation();
              const target = event.target;
              const item =
                target instanceof Element
                  ? target.closest('[role="menuitem"]')
                  : null;
              if (item) {
                closeMenu(!item.hasAttribute("data-opens-dialog"));
              }
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            {children}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={rootRef} className="inline-flex">
      <button
        ref={triggerRef}
        type="button"
        className={buttonClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (visibleDialogOpen()) {
            return;
          }
          setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (
            event.key === "ArrowDown" ||
            event.key === "Enter" ||
            event.key === " "
          ) {
            if (!open && !visibleDialogOpen()) {
              event.preventDefault();
              setOpen(true);
            }
          }
        }}
      >
        {buttonContent}
      </button>
      {menu}
    </div>
  );
}

export const coachMenuItemClassName =
  "block w-full rounded-xl px-3 py-2 text-left text-sm text-content transition hover:bg-panel-inset hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";
