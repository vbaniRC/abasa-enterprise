"use client";

import { useMemo, useRef, useState } from "react";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";
import { ImportConfirmStep } from "@/app/dashboard/members/import/_components/ImportConfirmStep";
import { ImportManualResolutionStep } from "@/app/dashboard/members/import/_components/ImportManualResolutionStep";
import {
  ImportPreviewStep,
  rowMatchesFilter,
  type PreviewFilter,
} from "@/app/dashboard/members/import/_components/ImportPreviewStep";
import { ImportMappingStep } from "@/app/dashboard/members/import/_components/ImportMappingStep";
import { ImportResultStep } from "@/app/dashboard/members/import/_components/ImportResultStep";
import { ImportUploadStep } from "@/app/dashboard/members/import/_components/ImportUploadStep";
import {
  loadImportExistingMembers,
  runMemberImportDryRun,
} from "@/app/dashboard/members/import/_lib/import-actions";
import { downloadDuplicateReviewReport } from "@/app/dashboard/members/import/_components/DuplicateReportDownload";
import { downloadExecutionReport } from "@/app/dashboard/members/import/_components/ExecutionReportDownload";
import {
  buildImportRows,
  parseImportFile,
  suggestColumnMapping,
  summarizePreview,
} from "@/app/dashboard/members/import/_lib/pipeline";
import type { ExistingMemberCandidate } from "@/app/dashboard/members/import/_lib/duplicates";
import {
  acceptedAutoSafeRecommendations,
  claimsAfterBulkUndo,
  claimsForAcceptedOwnerReview,
  assessManualResolution,
  emptyManualResolutionDecisions,
  retainUneditedBulkUndo,
  revertBulkPairDecisions,
  type ManualResolutionDecisions,
  type OwnerReviewBulkClaim,
} from "@/app/dashboard/members/import/_lib/manual-resolution";
import {
  clearIneligibleImportSelection,
  isMemberImportRowEligible,
} from "@/app/dashboard/members/import/_lib/selection";
import type {
  ColumnMapping,
  ImportExecutionResult,
  ImportRow,
  ParsedImportSheet,
} from "@/app/dashboard/members/import/_lib/types";

/**
 * Wizard steps (UI surface):
 * 1 Upload → 2 Mapping → 3 Preview → 4 Manual resolution → 5 Confirm → 6 Result
 * Pipeline under the hood also covers validate / duplicates / parents / dry-run.
 */
type WizardStep =
  | "upload"
  | "mapping"
  | "preview"
  | "review"
  | "confirm"
  | "result";

const STEP_ORDER: WizardStep[] = [
  "upload",
  "mapping",
  "preview",
  "review",
  "confirm",
  "result",
];

const STEP_LABELS: Record<WizardStep, string> = {
  upload: "Upload",
  mapping: "Mapping",
  preview: "Preview",
  review: "Manual resolution",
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
  const [existingMembers, setExistingMembers] = useState<
    ExistingMemberCandidate[]
  >([]);
  const [decisions, setDecisions] = useState<ManualResolutionDecisions>(
    emptyManualResolutionDecisions
  );
  const [bulkClaims, setBulkClaims] = useState<
    Record<string, OwnerReviewBulkClaim>
  >({});
  const [bulkUndo, setBulkUndo] = useState<Record<
    string,
    OwnerReviewBulkClaim
  > | null>(null);
  const [filter, setFilter] = useState<PreviewFilter>("all");
  const [result, setResult] = useState<ImportExecutionResult | null>(null);
  /** Bumps on cancel/start-over so late roster responses cannot reopen preview. */
  const loadGenerationRef = useRef(0);

  const summary = useMemo(() => summarizePreview(rows), [rows]);
  const resolution = useMemo(
    () => assessManualResolution(rows, decisions, existingMembers),
    [rows, decisions, existingMembers]
  );
  const stepIndex = STEP_ORDER.indexOf(step);

  function updateDecisions(next: ManualResolutionDecisions) {
    setDecisions(next);
    setBulkClaims((current) => {
      const kept: Record<string, OwnerReviewBulkClaim> = {};
      let changed = false;
      for (const [id, decision] of Object.entries(current)) {
        if (next.pairs[id] === decision) kept[id] = decision;
        else changed = true;
      }
      return changed ? kept : current;
    });
    setBulkUndo((current) => retainUneditedBulkUndo(current, next));
  }

  function handleBulkAccept(next: ManualResolutionDecisions) {
    const applied: Record<string, OwnerReviewBulkClaim> = {};
    for (const [id, decision] of Object.entries(next.pairs)) {
      if (decisions.pairs[id] != null) continue;
      if (decision === "keep_left" || decision === "keep_right") {
        applied[id] = decision;
      }
    }
    if (Object.keys(applied).length === 0) return;
    setBulkUndo(applied);
    setBulkClaims((current) => ({ ...current, ...applied }));
    setDecisions(next);
  }

  function handleUndoBulk() {
    if (!bulkUndo) return;
    const applied = bulkUndo;
    setDecisions((current) => revertBulkPairDecisions(current, applied));
    setBulkClaims((current) => claimsAfterBulkUndo(current, applied));
    setBulkUndo(null);
  }

  async function handleFileSelected(file: File) {
    loadGenerationRef.current += 1;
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
      setExistingMembers([]);
      setDecisions(emptyManualResolutionDecisions());
      setBulkClaims({});
      setBulkUndo(null);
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

  async function handleMappingContinue() {
    if (!sheet) return;
    const generation = ++loadGenerationRef.current;
    setBusy(true);
    setError(null);
    try {
      const loaded = await loadImportExistingMembers();
      if (generation !== loadGenerationRef.current) {
        return;
      }
      if (loaded.ok !== true) {
        setError(loaded.message);
        return;
      }
      setExistingMembers(loaded.members);
      const built = buildImportRows(sheet, mapping, loaded.members);
      if (generation !== loadGenerationRef.current) {
        return;
      }
      setRows(built);
      setDecisions(emptyManualResolutionDecisions());
      setBulkClaims({});
      setBulkUndo(null);
      setFilter("all");
      setStep("preview");
    } catch (err) {
      if (generation !== loadGenerationRef.current) {
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load existing members for duplicate detection."
      );
    } finally {
      if (generation === loadGenerationRef.current) {
        setBusy(false);
      }
    }
  }

  function toggleRow(rowNumber: number, selected: boolean) {
    setRows((current) =>
      current.map((row) => {
        if (row.rowNumber !== rowNumber) return row;
        // Ineligible rows cannot be selected (duplicates / invalid / errors).
        if (selected && !isMemberImportRowEligible(row)) {
          return { ...row, selected: false };
        }
        return { ...row, selected };
      })
    );
  }

  function toggleAllVisible(selected: boolean) {
    setRows((current) => {
      const visibleNumbers = new Set(
        current
          .filter((row) => rowMatchesFilter(row, filter))
          .map((row) => row.rowNumber)
      );
      return current.map((row) => {
        if (!visibleNumbers.has(row.rowNumber)) return row;
        if (!isMemberImportRowEligible(row)) {
          return { ...row, selected: false };
        }
        return { ...row, selected };
      });
    });
  }

  function handlePreviewContinue() {
    // Defence-in-depth before manual resolution: drop ineligible selection flags.
    setRows((current) => clearIneligibleImportSelection(current));
    setStep("review");
  }

  async function handleConfirm() {
    if (!resolution.admitPayload) {
      setError(resolution.publicMessage);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Explicit user action only — server dry-run with preflight recheck.
      // Manual resolution is revalidated before any payload is assembled.
      // Never persists while IMPORT_PRODUCTION_WRITES_ENABLED is false.
      const sanitized = clearIneligibleImportSelection(rows);
      if (sanitized !== rows) {
        setRows(sanitized);
      }
      const response = await runMemberImportDryRun(
        JSON.stringify({
          version: 1,
          rows: sanitized,
          decisions,
          recommendations: {
            ...acceptedAutoSafeRecommendations(resolution.pairs, decisions),
            ...claimsForAcceptedOwnerReview(bulkClaims, decisions),
          },
        })
      );
      if (response.ok !== true) {
        setError(response.message);
        return;
      }
      if (response.result.persisted) {
        setError(
          "Unexpected persisted=true — refusing to show a live import result while writes are disabled."
        );
        return;
      }
      setResult(response.result);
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
    loadGenerationRef.current += 1;
    setStep("upload");
    setBusy(false);
    setError(null);
    setSheet(null);
    setMapping({});
    setRows([]);
    setExistingMembers([]);
    setDecisions(emptyManualResolutionDecisions());
    setBulkClaims({});
    setBulkUndo(null);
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
          Pipeline:           parse → map → validate → duplicates → manual resolution → parents
          → preflight → dry-run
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
          busy={busy}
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
          onContinue={handlePreviewContinue}
          onBack={() => setStep("mapping")}
          onDownloadDuplicateReport={() => {
            void (async () => {
              try {
                setError(null);
                await downloadDuplicateReviewReport(rows);
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : "Could not build the duplicate report."
                );
              }
            })();
          }}
        />
      ) : null}

      {step === "review" ? (
        <ImportManualResolutionStep
          rows={rows}
          decisions={decisions}
          existingMembers={existingMembers}
          canUndoBulk={bulkUndo != null}
          onDecisionsChange={updateDecisions}
          onBulkAccept={handleBulkAccept}
          onUndoBulk={handleUndoBulk}
          onContinue={() => setStep("confirm")}
          onBack={() => setStep("preview")}
        />
      ) : null}

      {step === "confirm" ? (
        <ImportConfirmStep
          selectedCount={
            resolution.admitPayload
              ? resolution.counts.finalMemberCandidateCount
              : 0
          }
          wouldCreateMembers={
            resolution.admitPayload
              ? resolution.counts.finalMemberCandidateCount
              : 0
          }
          summary={summary}
          counts={resolution.counts}
          confirmBlocked={!resolution.admitPayload}
          blockReasons={
            resolution.rejected
              ? resolution.rejectionReasons
              : resolution.blockReasons
          }
          busy={busy}
          onConfirm={handleConfirm}
          onBack={() => setStep("review")}
        />
      ) : null}

      {step === "result" && result ? (
        <ImportResultStep
          result={result}
          onStartOver={handleStartOver}
          onBackToResolution={() => setStep("review")}
          onDownloadExecutionReport={() => {
            void (async () => {
              try {
                setError(null);
                await downloadExecutionReport(result, rows);
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : "Could not build the execution report."
                );
              }
            })();
          }}
        />
      ) : null}
    </div>
  );
}
