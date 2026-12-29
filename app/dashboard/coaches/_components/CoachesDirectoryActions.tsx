"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
import {
  CoachOverlayMenu,
  coachMenuItemClassName,
} from "@/app/dashboard/coaches/_components/CoachOverlayMenu";
import { CoachesPrintDialog } from "@/app/dashboard/coaches/_components/CoachesPrintDialog";
import { exportCoachesWorkbook } from "@/app/dashboard/coaches/_lib/coach-management-actions";
import type { CoachDirectoryFilters } from "@/app/dashboard/coaches/_lib/coach-directory";
import {
  serializeCoachesPrintColumns,
  type CoachesPrintColumnId,
} from "@/app/dashboard/coaches/_lib/coaches-print-columns";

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
  const staff = useCoachTerminology();
  const [printOpen, setPrintOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const dialogWasOpenRef = useRef(false);

  useEffect(() => {
    if (printOpen || excelOpen) {
      dialogWasOpenRef.current = true;
      return;
    }
    if (dialogWasOpenRef.current) {
      dialogWasOpenRef.current = false;
      rootRef.current
        ?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')
        ?.focus();
    }
  }, [printOpen, excelOpen]);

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
    } catch {
      setError("Coaches could not be exported.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className="inline-flex flex-col items-end">
      <CoachOverlayMenu
        label={staff.actionsMenu}
        buttonClassName={ui.btnSecondary}
        buttonContent={
          <>
            Actions
            <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
          </>
        }
        menuClassName="w-[min(18rem,calc(100vw-2rem))]"
      >
        <Link
          role="menuitem"
          href="/dashboard/coaches/new"
          className={coachMenuItemClassName}
        >
          + {staff.add}
        </Link>
        <button
          type="button"
          role="menuitem"
          data-opens-dialog=""
          className={coachMenuItemClassName}
          onClick={() => setPrintOpen(true)}
        >
          Print / PDF
        </button>
        <button
          type="button"
          role="menuitem"
          data-opens-dialog=""
          disabled={busy}
          className={`${coachMenuItemClassName} disabled:opacity-60`}
          onClick={() => setExcelOpen(true)}
        >
          {busy ? "Exporting…" : "Export to Excel"}
        </button>
      </CoachOverlayMenu>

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
