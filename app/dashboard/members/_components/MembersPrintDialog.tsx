"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { membersExportMessages } from "@/app/dashboard/members/_lib/members-export-i18n";
import {
  browserMembersPrintStorage,
  defaultMembersPrintPreference,
  membersPrintColumnLabel,
  moveMembersPrintColumn,
  readMembersExcelPreference,
  readMembersPrintPreference,
  selectedMembersPrintColumns,
  writeMembersExcelPreference,
  writeMembersPrintPreference,
  type MembersPrintColumnId,
  type MembersPrintPreference,
} from "@/app/dashboard/members/_lib/members-print-columns";

type MembersExportDialogKind = "pdf" | "excel";

type MembersPrintDialogProps = {
  kind?: MembersExportDialogKind;
  hasSelectedGroup?: boolean;
  onCancel: () => void;
  onConfirm: (
    columns: MembersPrintColumnId[],
    options?: { printByGroups: boolean }
  ) => void;
};

function initialPreference(kind: MembersExportDialogKind): MembersPrintPreference {
  if (typeof window === "undefined") return defaultMembersPrintPreference();
  const storage = browserMembersPrintStorage();
  return kind === "excel"
    ? readMembersExcelPreference(storage)
    : readMembersPrintPreference(storage);
}

export function MembersPrintDialog({
  kind = "pdf",
  hasSelectedGroup = false,
  onCancel,
  onConfirm,
}: MembersPrintDialogProps) {
  const messages = membersExportMessages();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [preference, setPreference] = useState<MembersPrintPreference>(() =>
    initialPreference(kind)
  );
  const [printByGroups, setPrintByGroups] = useState(false);
  const [groupError, setGroupError] = useState(false);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus();
    };
  }, [onCancel]);

  if (typeof document === "undefined") return null;

  const selected = selectedMembersPrintColumns(preference);
  const canConfirm = selected.length > 0;
  const title =
    kind === "excel"
      ? messages.customizeExcelReport
      : messages.customizePdfReport;
  const confirmLabel =
    kind === "excel" ? messages.exportToExcel : messages.previewPdf;
  const closeLabel =
    kind === "excel" ? messages.closeExcelDialog : messages.closePdfDialog;

  function toggleColumn(id: MembersPrintColumnId) {
    setPreference((current) => {
      const selectedSet = new Set(current.selected);
      if (selectedSet.has(id)) selectedSet.delete(id);
      else selectedSet.add(id);
      return { ...current, selected: current.order.filter((column) => selectedSet.has(column)) };
    });
  }

  function selectAll() {
    setPreference((current) => ({
      ...current,
      selected: [...current.order],
    }));
  }

  function clearSelection() {
    setPreference((current) => ({ ...current, selected: [] }));
  }

  function moveColumn(id: MembersPrintColumnId, direction: -1 | 1) {
    setPreference((current) => {
      const order = moveMembersPrintColumn(current.order, id, direction);
      const selectedSet = new Set(current.selected);
      return {
        order,
        selected: order.filter((column) => selectedSet.has(column)),
      };
    });
  }

  function confirmSelected() {
    if (!canConfirm) return;
    if (kind === "pdf" && printByGroups && !hasSelectedGroup) {
      setGroupError(true);
      return;
    }
    const storage = browserMembersPrintStorage();
    if (kind === "excel") writeMembersExcelPreference(storage, preference);
    else writeMembersPrintPreference(storage, preference);
    onConfirm(selected, { printByGroups: kind === "pdf" && printByGroups });
  }

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6">
      <button
        type="button"
        aria-label={closeLabel}
        className="absolute inset-0 bg-[rgb(2_6_23/0.72)] backdrop-blur-md"
        tabIndex={-1}
        onClick={onCancel}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[100dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-panel bg-background text-content shadow-xl outline-none sm:max-h-[min(92dvh,44rem)] sm:max-w-2xl sm:rounded-3xl"
      >
        <header className="border-b border-panel px-5 py-5 sm:px-6">
          <p className="text-xs font-medium uppercase tracking-[0.22em] text-content-faint">
            ABASA Enterprise
          </p>
          <h2 id={titleId} className="mt-1 text-2xl font-semibold text-heading">
            {title}
          </h2>
          <p className="mt-2 text-sm text-content-subtle">
            {messages.selectColumnsAndOrder}
          </p>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          <div className="mb-3 flex flex-wrap gap-2">
            <button type="button" className={ui.btnSecondary} onClick={selectAll}>
              {messages.selectAll}
            </button>
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={clearSelection}
            >
              {messages.clearSelection}
            </button>
          </div>

          <ul className="space-y-2">
            {preference.order.map((id, index) => {
              const checked = preference.selected.includes(id);
              const label = membersPrintColumnLabel(id);
              return (
                <li
                  key={id}
                  className="flex items-center gap-3 rounded-2xl border border-panel bg-panel-inset px-3 py-2"
                >
                  <label className="flex min-w-0 flex-1 items-center gap-3 text-sm text-heading">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleColumn(id)}
                    />
                    <span>{label}</span>
                  </label>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      className="rounded-full border border-panel px-2 py-1 text-xs font-semibold text-content-muted disabled:opacity-40"
                      disabled={index === 0}
                      aria-label={messages.moveColumnUp(label)}
                      onClick={() => moveColumn(id, -1)}
                    >
                      {messages.moveUp}
                    </button>
                    <button
                      type="button"
                      className="rounded-full border border-panel px-2 py-1 text-xs font-semibold text-content-muted disabled:opacity-40"
                      disabled={index === preference.order.length - 1}
                      aria-label={messages.moveColumnDown(label)}
                      onClick={() => moveColumn(id, 1)}
                    >
                      {messages.moveDown}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 rounded-2xl border border-panel bg-panel-soft px-4 py-3">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-content-faint">
              {messages.selectedColumnsPreview}
            </p>
            {selected.length === 0 ? (
              <p className="mt-2 text-sm text-danger" role="status">
                {messages.selectAtLeastOneColumn}
              </p>
            ) : (
              <p className="mt-2 text-sm text-heading">
                {selected.map((id) => membersPrintColumnLabel(id)).join(" · ")}
              </p>
            )}
          </div>

          {kind === "pdf" ? (
            <div className="mt-4 rounded-2xl border border-panel bg-panel-inset px-3 py-2">
              <label className="flex items-center gap-3 text-sm text-heading">
                <input
                  type="checkbox"
                  checked={printByGroups}
                  onChange={(event) => {
                    setPrintByGroups(event.target.checked);
                    setGroupError(false);
                  }}
                />
                <span>{messages.printByGroups}</span>
              </label>
              {groupError ? (
                <p className="mt-2 text-sm text-danger" role="alert">
                  {messages.selectAtLeastOneGroup}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <footer className="flex flex-col-reverse gap-2 border-t border-panel px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button type="button" className={ui.btnSecondary} onClick={onCancel}>
            {messages.cancel}
          </button>
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={!canConfirm}
            onClick={confirmSelected}
          >
            {confirmLabel}
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}
