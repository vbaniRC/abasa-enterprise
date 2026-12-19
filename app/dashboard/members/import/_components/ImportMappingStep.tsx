"use client";

import { useId } from "react";

import { ModuleAlert, ModuleInset, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  importTargetFieldLabels,
} from "@/app/dashboard/members/import/_lib/pipeline";
import type {
  ColumnMapping,
  ImportTargetField,
  ParsedImportSheet,
} from "@/app/dashboard/members/import/_lib/types";

type ImportMappingStepProps = {
  sheet: ParsedImportSheet;
  mapping: ColumnMapping;
  onChange: (next: ColumnMapping) => void;
  onContinue: () => void;
  onBack: () => void;
  busy?: boolean;
  hideActions?: boolean;
};

export function ImportMappingStep({
  sheet,
  mapping,
  onChange,
  onContinue,
  onBack,
  busy = false,
  hideActions = false,
}: ImportMappingStepProps) {
  const formId = useId();
  const fields = importTargetFieldLabels().filter((item) => item.field !== "skip");

  function isCombinedSurnameFirstHeader(header: string): boolean {
    const norm = header
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ");
    return norm === "prezime i ime" || norm.startsWith("prezime i ime ");
  }

  function setField(field: ImportTargetField, header: string) {
    const value = header === "" ? null : header;
    const next: ColumnMapping = { ...mapping, [field]: value };

    if (field === "last_name") {
      const wasMirrored =
        Boolean(mapping.first_name) &&
        mapping.first_name === mapping.last_name;

      // Only auto-link first_name when the chosen header is surname-first combined.
      if (value && isCombinedSurnameFirstHeader(value)) {
        if (!mapping.first_name || wasMirrored) {
          next.first_name = value;
        }
      } else if (wasMirrored) {
        // Remapped away from a combined header — drop the stale mirrored first_name
        // so applyColumnMapping does not treat the old combined column as first name.
        next.first_name = null;
      }
    }

    onChange(next);
  }

  const hasNameMapping = Boolean(mapping.last_name || mapping.first_name);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 2</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">Map columns</h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          Match source headers from <span className="text-heading">{sheet.sheetName}</span>{" "}
          ({sheet.rowCount} rows) to member fields. Unsupported fields stay on
          the row for preview only.
        </p>
      </div>

      {sheet.warnings.length > 0 ? (
        <ModuleAlert tone="warning">
          {sheet.warnings.join(" ")}
        </ModuleAlert>
      ) : null}

      <ModuleInset>
        <p className="text-xs uppercase tracking-[0.18em] text-content-subtle">
          Detected headers
        </p>
        <p className="mt-2 text-sm text-content-muted">
          {sheet.headers.length > 0 ? sheet.headers.join(" · ") : "None"}
        </p>
      </ModuleInset>

      <form
        id={formId}
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          onContinue();
        }}
      >
        {fields.map(({ field, label }) => {
          const selectId = `${formId}-${field}`;
          return (
            <div key={field}>
              <label htmlFor={selectId} className={ui.label}>
                {label}
              </label>
              <select
                id={selectId}
                className={ui.input}
                value={mapping[field] ?? ""}
                onChange={(event) => setField(field, event.target.value)}
              >
                <option value="">— Not mapped —</option>
                {sheet.headers.map((header) => (
                  <option key={`${field}-${header}`} value={header}>
                    {header}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </form>

      {!hasNameMapping ? (
        <ModuleAlert tone="danger">
          Map at least a name column before continuing.
        </ModuleAlert>
      ) : null}

      {hideActions ? null : (
      <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={onBack}
          disabled={busy}
        >
          Back
        </button>
        <button
          type="submit"
          form={formId}
          className={ui.btnPrimary}
          disabled={busy || !hasNameMapping || sheet.rowCount === 0}
        >
          {busy ? "Checking duplicates…" : "Continue to preview"}
        </button>
      </div>
      )}
    </div>
  );
}
