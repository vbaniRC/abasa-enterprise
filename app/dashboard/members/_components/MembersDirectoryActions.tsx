"use client";

import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDownIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { exportMembersWorkbook } from "@/app/dashboard/members/_lib/actions";
import type { MembersQuery } from "@/app/dashboard/members/_lib/types";

const menuItemClassName =
  "block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading";

type MembersDirectoryActionsProps = {
  search: string;
  status: string;
  program: string;
  group: string;
};

type MenuPosition = {
  top: number;
  left: number;
  width: number;
};

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function printHref(filters: MembersDirectoryActionsProps): string {
  const query = new URLSearchParams();
  if (filters.search) query.set("search", filters.search);
  if (filters.status && filters.status !== "all") query.set("status", filters.status);
  if (filters.program) query.set("program", filters.program);
  if (filters.group) query.set("group", filters.group);
  const queryString = query.toString();
  return queryString
    ? `/dashboard/members/print?${queryString}`
    : "/dashboard/members/print";
}

function menuPositionForButton(button: HTMLButtonElement, menuHeight: number): MenuPosition {
  const rect = button.getBoundingClientRect();
  const width = Math.min(288, window.innerWidth - 32);
  const left = Math.min(
    Math.max(16, rect.right - width),
    window.innerWidth - width - 16
  );
  const below = rect.bottom + 8;
  const above = rect.top - menuHeight - 8;
  const fitsBelow = below + menuHeight <= window.innerHeight - 8;
  const top = fitsBelow || above < 8 ? below : above;
  return { top, left, width };
}

export function MembersDirectoryActions(filters: MembersDirectoryActionsProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<MenuPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open) {
      setMenuPosition(null);
      return;
    }

    function updatePosition() {
      if (!buttonRef.current) return;
      const menuHeight = menuRef.current?.offsetHeight ?? 176;
      const next = menuPositionForButton(buttonRef.current, menuHeight);
      setMenuPosition((current) =>
        current &&
        current.top === next.top &&
        current.left === next.left &&
        current.width === next.width
          ? current
          : next
      );
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !menuRef.current) return;
    const next = menuPositionForButton(
      buttonRef.current,
      menuRef.current.offsetHeight
    );
    setMenuPosition((current) =>
      current &&
      current.top === next.top &&
      current.left === next.left &&
      current.width === next.width
        ? current
        : next
    );
  }, [open, menuPosition]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function exportExcel() {
    setBusy(true);
    setError(null);
    try {
      const query: MembersQuery = {
        search: filters.search,
        status: filters.status === "active" || filters.status === "inactive"
          ? filters.status
          : "all",
        program: filters.program,
        group: filters.group,
      };
      const result = await exportMembersWorkbook(query);
      const binary = atob(result.base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      const blob = new Blob([bytes], { type: XLSX_MIME });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setOpen(false);
    } catch {
      setOpen(false);
      setError("Members could not be exported.");
    } finally {
      setBusy(false);
    }
  }

  const menu =
    open && menuPosition
      ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label="Members actions"
            className="fixed z-50 rounded-2xl border border-panel bg-panel p-1 shadow-panel"
            style={{
              top: menuPosition.top,
              left: menuPosition.left,
              width: menuPosition.width,
            }}
          >
            <Link
              role="menuitem"
              href="/dashboard/members/add"
              className={menuItemClassName}
              onClick={() => setOpen(false)}
            >
              + Add member
            </Link>
            <Link
              role="menuitem"
              href="/dashboard/members/import"
              className={menuItemClassName}
              onClick={() => setOpen(false)}
            >
              Import Excel
            </Link>
            <a
              role="menuitem"
              href={printHref(filters)}
              className={menuItemClassName}
              onClick={() => setOpen(false)}
            >
              Print Members to PDF
            </a>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              className="block w-full rounded-xl px-3 py-2 text-left text-sm text-content transition hover:bg-panel-inset hover:text-heading disabled:opacity-60"
              onClick={() => {
                void exportExcel();
              }}
            >
              {busy ? "Exporting…" : "Export Members to Excel"}
            </button>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={rootRef} className="relative inline-flex flex-col items-stretch sm:items-end">
      <button
        ref={buttonRef}
        type="button"
        className={ui.btnSecondary}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        Actions
        <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
      </button>

      {menu}

      {error ? (
        <p className="mt-2 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
