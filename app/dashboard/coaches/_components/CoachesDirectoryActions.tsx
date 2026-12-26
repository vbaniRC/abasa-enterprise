"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { CoachesPrintDialog } from "@/app/dashboard/coaches/_components/CoachesPrintDialog";
import { exportCoachesWorkbook } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import type { CoachDirectoryFilters } from "@/app/dashboard/coaches/_lib/coach-directory";
import {
  serializeCoachesPrintColumns,
  type CoachesPrintColumnId,
} from "@/app/dashboard/coaches/_lib/coaches-print-columns";

const menuItemClassName =
  "block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function printHref(
  filters: CoachDirectoryFilters,
  columns: CoachesPrintColumnId[]
): string {
  const query = new URLSearchParams();
  if (filters.search) query.set("q", filters.search);
  if (filters.status !== "all") query.set("status", filters.status);
  if (filters.program) query.set("program", filters.program);
  if (filters.group) query.set("group", filters.group);
  query.set("columns", serializeCoachesPrintColumns(columns));
  return `/dashboard/coaches/print?${query.toString()}`;
}

export function CoachesDirectoryActions({
  filters,
}: {
  filters: CoachDirectoryFilters;
}) {
  const [open, setOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }

      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }

      const items = Array.from(
        rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
      );
      if (items.length === 0) return;
      event.preventDefault();
      const currentIndex = items.findIndex((item) => item === document.activeElement);
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex =
        currentIndex < 0
          ? event.key === "ArrowDown"
            ? 0
            : items.length - 1
          : (currentIndex + delta + items.length) % items.length;
      items[nextIndex]?.focus();
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function exportExcel(columns: CoachesPrintColumnId[]) {
    setBusy(true);
    setError(null);
    try {
      const result = await exportCoachesWorkbook(filters, columns);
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
      setError("Coaches could not be exported.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className="inline-flex flex-col items-end">
      <div className="relative inline-flex">
        <button
          ref={buttonRef}
          type="button"
          className={ui.btnSecondary}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen((current) => !current)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
              if (!open) {
                event.preventDefault();
                setOpen(true);
              }
            }
          }}
        >
          Actions
          <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
        </button>

        {open ? (
          <div
            id={menuId}
            role="menu"
            aria-label="Coaches actions"
            className="absolute right-0 top-full z-30 mt-2 w-[min(18rem,calc(100vw-5rem))] rounded-2xl border border-panel bg-surface-overlay p-1 shadow-panel"
          >
            <Link
              role="menuitem"
              href="/dashboard/coaches/new"
              className={menuItemClassName}
              onClick={() => setOpen(false)}
            >
              + Add Coach
            </Link>
            <button
              type="button"
              role="menuitem"
              className="block w-full rounded-xl px-3 py-2 text-left text-sm text-content transition hover:bg-panel-inset hover:text-heading"
              onClick={() => {
                setOpen(false);
                setPrintOpen(true);
              }}
            >
              Print / PDF
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              className="block w-full rounded-xl px-3 py-2 text-left text-sm text-content transition hover:bg-panel-inset hover:text-heading disabled:opacity-60"
              onClick={() => {
                setOpen(false);
                setExcelOpen(true);
              }}
            >
              {busy ? "Exporting…" : "Export to Excel"}
            </button>
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="mt-2 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {printOpen ? (
        <CoachesPrintDialog
          kind="pdf"
          onCancel={() => setPrintOpen(false)}
          onConfirm={(columns) => {
            setPrintOpen(false);
            window.location.assign(printHref(filters, columns));
          }}
        />
      ) : null}

      {excelOpen ? (
        <CoachesPrintDialog
          kind="excel"
          onCancel={() => setExcelOpen(false)}
          onConfirm={(columns) => {
            setExcelOpen(false);
            void exportExcel(columns);
          }}
        />
      ) : null}
    </div>
  );
}
