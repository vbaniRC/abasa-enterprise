"use client";

import { useMemo, useState } from "react";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import { ImportConfirmStep } from "@/app/dashboard/members/import/_components/ImportConfirmStep";
import {
  ImportPreviewStep,
  type PreviewFilter,
} from "@/app/dashboard/members/import/_components/ImportPreviewStep";
import { ImportMappingStep } from "@/app/dashboard/members/import/_components/ImportMappingStep";
import { ImportResultStep } from "@/app/dashboard/members/import/_components/ImportResultStep";
import { ImportUploadStep } from "@/app/dashboard/members/import/_components/ImportUploadStep";
import {
  buildImportRows,
  executeMemberImportDryRun,
  parseImportFile,
  suggestColumnMapping,
  summarizePreview,
} from "@/app/dashboard/members/import/_lib/pipeline";
import type {
  ColumnMapping,
  ImportExecutionResult,
  ImportRow,
  ParsedImportSheet,
} from "@/app/dashboard/members/import/_lib/types";

/**
 * Wizard steps (UI surface):
 * 1 Upload → 2 Mapping → 3 Preview → 4 Confirm → 5 Result
 * Pipeline under the hood also covers validate / duplicates / parents / dry-run
 * (compose step 6 conceptually via confirm → result execution).
 */
type WizardStep =
  | "upload"
  | "mapping"
  | "preview"
  | "confirm"
  | "result";

const STEP_ORDER: WizardStep[] = [
  "upload",
  "mapping",
  "preview",
  "confirm",
  "result",
];

const STEP_LABELS: Record<WizardStep, string> = {
  upload: "Upload",
  mapping: "Mapping",
  preview: "Preview",
  confirm: "Confirm",
  result: "Result",
};

export function ImportWizard() {
  const [step, setStep] = useState<WizardStep>("upload");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<ParsedImportSheet | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [filter, setFilter] = useState<PreviewFilter>("all");
  const [result, setResult] = useState<ImportExecutionResult | null>(null);

  const summary = useMemo(() => summarizePreview(rows), [rows]);
  const selectedCount = useMemo(
    () => rows.filter((row) => row.selected).length,
    [rows]
  );
  const stepIndex = STEP_ORDER.indexOf(step);

  async function handleFileSelected(file: File) {
    setBusy(true);
    setError(null);
    try {
      const parsed = await parseImportFile(file);
      if (parsed.rowCount === 0 && parsed.headers.length === 0) {
        setError(
          parsed.warnings[0] ??
            "Could not read any rows from that file. Try a CSV export."
        );
        setBusy(false);
        return;
      }
      setSheet(parsed);
      setMapping(suggestColumnMapping(parsed.headers));
      setRows([]);
      setResult(null);
      setFilter("all");
      setStep("mapping");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to parse the upload."
      );
    } finally {
      setBusy(false);
    }
  }

  function handleMappingContinue() {
    if (!sheet) return;
    const built = buildImportRows(sheet, mapping);
    setRows(built);
    setFilter("all");
    setStep("preview");
  }

  function toggleRow(rowNumber: number, selected: boolean) {
    setRows((current) =>
      current.map((row) =>
        row.rowNumber === rowNumber ? { ...row, selected } : row
      )
    );
  }

  function toggleAllVisible(selected: boolean) {
    setRows((current) => {
      const visibleNumbers = new Set(
        current
          .filter((row) => {
            const hasError = row.issues.some((i) => i.severity === "error");
            const hasWarning = row.issues.some((i) => i.severity === "warning");
            switch (filter) {
              case "valid":
                return !hasError && row.duplicateClass !== "INVALID";
              case "warnings":
                return hasWarning;
              case "errors":
                return hasError || row.duplicateClass === "INVALID";
              case "duplicates":
                return (
                  row.duplicateClass === "POSSIBLE_DUPLICATE" ||
                  row.duplicateClass === "EXACT_MATCH"
                );
              default:
                return true;
            }
          })
          .map((row) => row.rowNumber)
      );
      return current.map((row) =>
        visibleNumbers.has(row.rowNumber) ? { ...row, selected } : row
      );
    });
  }

  async function handleConfirm() {
    setBusy(true);
    setError(null);
    try {
      // Explicit user action only — no auto-import.
      const dryRun = executeMemberImportDryRun(rows);
      setResult(dryRun);
      setStep("result");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Dry-run execution failed."
      );
    } finally {
      setBusy(false);
    }
  }

  function handleStartOver() {
    setStep("upload");
    setBusy(false);
    setError(null);
    setSheet(null);
    setMapping({});
    setRows([]);
    setFilter("all");
    setResult(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <nav aria-label="Import steps">
        <ol className="flex flex-wrap gap-2">
          {STEP_ORDER.map((id, index) => {
            const active = id === step;
            const done = index < stepIndex;
            return (
              <li key={id}>
                <span
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] ${
                    active
                      ? "border-accent/40 bg-accent/10 text-accent-strong"
                      : done
                        ? "border-success/25 bg-success/10 text-success"
                        : "border-panel bg-panel-inset text-content-muted"
                  }`}
                >
                  <span aria-hidden="true">{index + 1}</span>
                  {STEP_LABELS[id]}
                </span>
              </li>
            );
          })}
        </ol>
        <p className={`${ui.kicker} mt-4`}>
          Pipeline: parse → map → validate → duplicates → parents → dry-run
        </p>
      </nav>

      {error && step !== "upload" ? (
        <ModuleAlert tone="danger">{error}</ModuleAlert>
      ) : null}

      {step === "upload" ? (
        <ImportUploadStep
          busy={busy}
          error={error}
          onFileSelected={handleFileSelected}
        />
      ) : null}

      {step === "mapping" && sheet ? (
        <ImportMappingStep
          sheet={sheet}
          mapping={mapping}
          onChange={setMapping}
          onContinue={handleMappingContinue}
          onBack={handleStartOver}
        />
      ) : null}

      {step === "preview" ? (
        <ImportPreviewStep
          rows={rows}
          summary={summary}
          filter={filter}
          onFilterChange={setFilter}
          onToggleRow={toggleRow}
          onToggleAllVisible={toggleAllVisible}
          onContinue={() => setStep("confirm")}
          onBack={() => setStep("mapping")}
        />
      ) : null}

      {step === "confirm" ? (
        <ImportConfirmStep
          selectedCount={selectedCount}
          summary={summary}
          busy={busy}
          onConfirm={handleConfirm}
          onBack={() => setStep("preview")}
        />
      ) : null}

      {step === "result" && result ? (
        <ImportResultStep result={result} onStartOver={handleStartOver} />
      ) : null}
    </div>
  );
}
