"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { MembersPrintDialog } from "@/app/dashboard/members/_components/MembersPrintDialog";
import { exportMembersWorkbook } from "@/app/dashboard/members/_lib/actions";
import { parseMembersGroupFilter } from "@/app/dashboard/members/_lib/members-group-filter";
import { MEMBERS_PRINT_BY_GROUPS_PARAM } from "@/app/dashboard/members/_lib/members-print-groups";
import {
  serializeMembersPrintColumns,
  type MembersPrintColumnId,
} from "@/app/dashboard/members/_lib/members-print-columns";
import type { MembersQuery } from "@/app/dashboard/members/_lib/types";

const menuItemClassName =
  "block rounded-xl px-3 py-2 text-sm text-content transition hover:bg-panel-inset hover:text-heading";

type MembersDirectoryActionsProps = {
  search: string;
  status: string;
  program: string;
  group: string;
};

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function printHref(
  filters: MembersDirectoryActionsProps,
  columns: MembersPrintColumnId[],
  printByGroups: boolean
): string {
  const query = new URLSearchParams();
  if (filters.search) query.set("search", filters.search);
  if (filters.status && filters.status !== "all") query.set("status", filters.status);
  if (filters.program) query.set("program", filters.program);
  if (filters.group) query.set("group", filters.group);
  query.set("columns", serializeMembersPrintColumns(columns));
  if (printByGroups) query.set(MEMBERS_PRINT_BY_GROUPS_PARAM, "1");
  return `/dashboard/members/print?${query.toString()}`;
}

export function MembersDirectoryActions(filters: MembersDirectoryActionsProps) {
  const [open, setOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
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

  async function exportExcel(columns: MembersPrintColumnId[]) {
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
      const result = await exportMembersWorkbook(query, columns);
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

  return (
    <div ref={rootRef} className="inline-flex flex-col items-end">
      <div className="relative inline-flex">
        <button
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

        {open ? (
          <div
            id={menuId}
            role="menu"
            aria-label="Members actions"
            className="absolute right-0 top-full z-30 mt-2 w-[min(18rem,calc(100vw-5rem))] rounded-2xl border border-panel bg-surface-overlay p-1 shadow-panel"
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
            <button
              type="button"
              role="menuitem"
              className="block w-full rounded-xl px-3 py-2 text-left text-sm text-content transition hover:bg-panel-inset hover:text-heading"
              onClick={() => {
                setOpen(false);
                setPrintOpen(true);
              }}
            >
              Print Members to PDF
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
              {busy ? "Exporting…" : "Export Members to Excel"}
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
        <MembersPrintDialog
          kind="pdf"
          hasSelectedGroup={parseMembersGroupFilter(filters.group).length > 0}
          onCancel={() => setPrintOpen(false)}
          onConfirm={(columns, options) => {
            setPrintOpen(false);
            window.location.assign(
              printHref(filters, columns, Boolean(options?.printByGroups))
            );
          }}
        />
      ) : null}

      {excelOpen ? (
        <MembersPrintDialog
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
