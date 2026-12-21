"use client";

import { useMemo, useRef, useState } from "react";

import { ModuleAlert } from "@/app/dashboard/_components/ModuleShell";
import { ImportConfirmStep } from "@/app/dashboard/members/import/_components/ImportConfirmStep";
import { ImportManualResolutionStep } from "@/app/dashboard/members/import/_components/ImportManualResolutionStep";
import {
  ImportPreviewStep,
  rowMatchesFilter,
  type PreviewFilter,
} from "@/app/dashboard/members/import/_components/ImportPreviewStep";
import {
  columnMappingConflicts,
  ImportMappingStep,
} from "@/app/dashboard/members/import/_components/ImportMappingStep";
import { ImportResultStep } from "@/app/dashboard/members/import/_components/ImportResultStep";
import { ImportUploadStep } from "@/app/dashboard/members/import/_components/ImportUploadStep";
import { ImportWizardFrame } from "@/app/dashboard/members/import/_components/ImportWizardFrame";
import {
  loadImportExistingMembers,
  reconcileMemberImportRun,
  runMemberImportDryRun,
  runMemberImportLive,
  runMemberImportTestLive,
} from "@/app/dashboard/members/import/_lib/import-actions";
import { IMPORT_UNAVAILABLE_MESSAGE } from "@/app/dashboard/members/import/_lib/incident-control";
import {
  createLiveRunId,
  decideLiveSubmit,
  interpretLiveImportResponse,
  type LiveImportPresentation,
} from "@/app/dashboard/members/import/_lib/live-import-ui";
import {
  livePlanMatchesReviewedPlan,
  MANAGER_LIVE_CONFIRMATION,
} from "@/app/dashboard/members/import/_lib/manager-import-authorization";
import { downloadDuplicateReviewReport } from "@/app/dashboard/members/import/_components/DuplicateReportDownload";
import { downloadExecutionReport, downloadLiveImportSummary } from "@/app/dashboard/members/import/_components/ExecutionReportDownload";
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
import {
  type ColumnMapping,
  type ImportExecutionResult,
  type ImportRow,
  type ParsedImportSheet,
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

type RosterCheck = "idle" | "checking" | "ready" | "failed";

export function interpretDryRunResponse(
  response: unknown
): "simulated" | "failed" | "refused" | "unknown" {
  if (!response || typeof response !== "object") return "unknown";
  const value = response as {
    ok?: unknown;
    result?: { persisted?: unknown };
  };
  if (value.ok === false) return "failed";
  if (value.ok !== true) return "unknown";
  if (!value.result || typeof value.result !== "object") return "unknown";
  if (value.result.persisted === false) return "simulated";
  if (value.result.persisted === true) return "refused";
  return "unknown";
}

function rowNavigationBlock(row: ImportRow): string {
  const errors = row.issues
    .filter((issue) => issue.severity === "error")
    .map((issue) => issue.message);
  if (errors.length > 0) return errors.join(" ");
  if (row.duplicateClass === "EXACT_MATCH") {
    return "It matches an existing club member.";
  }
  if (
    row.duplicateClass === "POSSIBLE_DUPLICATE" ||
    row.duplicateClass === "NEEDS_REVIEW"
  ) {
    return "It needs a duplicate decision before it can be imported.";
  }
  return "It is not eligible to import.";
}

export function ImportWizard({
  clubName = null,
  testLiveWritesEnabled = false,
  managerImportEnabled = false,
  managerLiveAvailable = true,
}: {
  clubName?: string | null;
  testLiveWritesEnabled?: boolean;
  /**
   * True only after the server has required a club manager. The database
   * still enforces the session club and the emergency stop.
   */
  managerImportEnabled?: boolean;
  /** False only when the server reports that new imports are unavailable. */
  managerLiveAvailable?: boolean;
}) {
  const liveControlEnabled = !managerImportEnabled && testLiveWritesEnabled;
  const [step, setStep] = useState<WizardStep>("upload");
  const [busy, setBusy] = useState(false);
  const [rosterCheck, setRosterCheck] = useState<RosterCheck>("idle");
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<ParsedImportSheet | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [dryRunAcknowledged, setDryRunAcknowledged] = useState(false);
  const [testLiveConfirmation, setTestLiveConfirmation] = useState("");
  const [liveOutcome, setLiveOutcome] = useState<LiveImportPresentation | null>(
    null
  );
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
  const confirmLockRef = useRef(false);
  const liveRunIdRef = useRef<string | null>(null);
  const livePayloadRef = useRef<string | null>(null);
  const canonicalFingerprintRef = useRef<string | null>(null);
  const reviewedPlanRef = useRef<string | null>(null);

  function invalidateReviewedPlan() {
    canonicalFingerprintRef.current = null;
    reviewedPlanRef.current = null;
  }

  const summary = useMemo(() => summarizePreview(rows), [rows]);
  const resolution = useMemo(
    () => assessManualResolution(rows, decisions, existingMembers),
    [rows, decisions, existingMembers]
  );
  const stepIndex = STEP_ORDER.indexOf(step);

  function updateDecisions(next: ManualResolutionDecisions) {
    invalidateReviewedPlan();
    setDryRunAcknowledged(false);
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
    invalidateReviewedPlan();
    setBulkUndo(applied);
    setBulkClaims((current) => ({ ...current, ...applied }));
    setDecisions(next);
  }

  function handleUndoBulk() {
    if (!bulkUndo) return;
    invalidateReviewedPlan();
    const applied = bulkUndo;
    setDecisions((current) => revertBulkPairDecisions(current, applied));
    setBulkClaims((current) => claimsAfterBulkUndo(current, applied));
    setBulkUndo(null);
  }

  async function handleFileSelected(file: File) {
    const generation = ++loadGenerationRef.current;
    setBusy(true);
    setRosterCheck("idle");
    setError(null);
    // Drop the previous file before parsing so Step 3 cannot keep its rows.
    setFileName(file.name);
    setSheet(null);
    setMapping({});
    setRows([]);
    invalidateReviewedPlan();
    setExistingMembers([]);
    setDecisions(emptyManualResolutionDecisions());
    setBulkClaims({});
    setBulkUndo(null);
    setResult(null);
    setLiveOutcome(null);
    setDryRunAcknowledged(false);
    setFilter("all");
    setStep("upload");
    try {
      const parsed = await parseImportFile(file);
      if (generation !== loadGenerationRef.current) return;
      if (parsed.rowCount === 0 && parsed.headers.length === 0) {
        setError(
          parsed.warnings[0] ??
            "Could not read any rows from that file. Try a CSV export."
        );
        return;
      }
      setSheet(parsed);
      setMapping(suggestColumnMapping(parsed.headers));
    } catch (err) {
      if (generation !== loadGenerationRef.current) return;
      setError(
        err instanceof Error ? err.message : "Failed to parse the upload."
      );
    } finally {
      if (generation === loadGenerationRef.current) setBusy(false);
    }
  }

  async function handleMappingContinue() {
    if (!sheet || !fileName) return;
    const generation = ++loadGenerationRef.current;
    const sourceSheet = sheet;
    const sourceMapping = mapping;
    // Paint this file's rows immediately. Do not reuse another file's roster.
    invalidateReviewedPlan();
    setRows(buildImportRows(sourceSheet, sourceMapping, []));
    setExistingMembers([]);
    setDecisions(emptyManualResolutionDecisions());
    setBulkClaims({});
    setBulkUndo(null);
    setFilter("all");
    setDryRunAcknowledged(false);
    setStep("preview");
    setRosterCheck("checking");
    setError(null);
    try {
      const loaded = await loadImportExistingMembers();
      if (generation !== loadGenerationRef.current) return;
      if (loaded.ok !== true) {
        setRosterCheck("failed");
        setError(loaded.message);
        return;
      }
      setExistingMembers(loaded.members);
      if (generation !== loadGenerationRef.current) return;
      setRows(buildImportRows(sourceSheet, sourceMapping, loaded.members));
      setRosterCheck("ready");
    } catch (err) {
      if (generation !== loadGenerationRef.current) return;
      setRosterCheck("failed");
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load existing members for duplicate detection."
      );
    }
  }

  function toggleRow(rowNumber: number, selected: boolean) {
    invalidateReviewedPlan();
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
    invalidateReviewedPlan();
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
    if (confirmLockRef.current || busy) return;
    if (!resolution.admitPayload) {
      setError(resolution.publicMessage);
      return;
    }
    confirmLockRef.current = true;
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
      const reviewed = importRequestJson(sanitized, null);
      const response = await runMemberImportDryRun(reviewed);
      const outcome = interpretDryRunResponse(response);
      if (outcome === "failed") {
        setError(
          response.ok === false
            ? response.message
            : "Dry-run did not complete."
        );
        return;
      }
      if (outcome !== "simulated" || response.ok !== true) {
        setError(
          "Refusing to show this result. The dry-run did not confirm persisted=false."
        );
        return;
      }
      setLiveOutcome(null);
      canonicalFingerprintRef.current = response.result.canonicalFingerprint ?? null;
      reviewedPlanRef.current =
        canonicalFingerprintRef.current == null ? null : reviewed;
      setResult(response.result);
      setStep("result");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Dry-run execution failed."
      );
    } finally {
      confirmLockRef.current = false;
      setBusy(false);
    }
  }

  function importRequestJson(
    sanitized: ImportRow[],
    confirmationFingerprint: string | null
  ) {
    return JSON.stringify({
      version: 2,
      mapping,
      corrections: [],
      confirmationFingerprint,
      rows: sanitized,
      decisions,
      recommendations: {
        ...acceptedAutoSafeRecommendations(resolution.pairs, decisions),
        ...claimsForAcceptedOwnerReview(bulkClaims, decisions),
      },
    });
  }

  async function handleLiveImport() {
    if (confirmClose) return;
    if (managerImportEnabled) {
      await submitManagerLiveImport();
      return;
    }
    if (!liveControlEnabled) {
      setError(
        "TEST-ONLY live import is unavailable for this environment. The import action was not called."
      );
      return;
    }
    if (testLiveConfirmation.trim() !== "CONFIRM TEST LIVE IMPORT") {
      setError("Type the confirmation before TEST-ONLY live import.");
      return;
    }
    if (!resolution.admitPayload) {
      setError(resolution.publicMessage);
      return;
    }
    const sanitized = clearIneligibleImportSelection(rows);
    const payload = importRequestJson(sanitized, canonicalFingerprintRef.current);
    const decision = decideLiveSubmit({
      writesEnabled: liveControlEnabled,
      inFlight: confirmLockRef.current || busy,
      runId: livePayloadRef.current === payload ? liveRunIdRef.current : null,
      createRunId: createLiveRunId,
    });
    if (decision.action === "closed_gate") {
      setError(
        "TEST-ONLY live import is unavailable for this environment. The import action was not called."
      );
      return;
    }
    if (decision.action === "ignore") return;
    liveRunIdRef.current = decision.runId;
    livePayloadRef.current = payload;
    confirmLockRef.current = true;
    setBusy(true);
    setError(null);
    try {
      if (sanitized !== rows) setRows(sanitized);
      const response = await runMemberImportTestLive(
        payload,
        testLiveConfirmation.trim(),
        decision.runId
      );
      const presentation = interpretLiveImportResponse(
        response,
        decision.runId
      );
      setResult(null);
      setLiveOutcome(presentation);
      if (
        presentation.kind === "closed_gate" ||
        presentation.kind === "rejected"
      ) {
        setError(presentation.message);
        return;
      }
      setStep("result");
    } catch {
      const presentation = interpretLiveImportResponse(null, decision.runId);
      setResult(null);
      setLiveOutcome(presentation);
      setStep("result");
    } finally {
      confirmLockRef.current = false;
      setBusy(false);
    }
  }

  function handleStartOver() {
    loadGenerationRef.current += 1;
    setStep("upload");
    setBusy(false);
    setRosterCheck("idle");
    setError(null);
    setSheet(null);
    setFileName(null);
    setMapping({});
    setRows([]);
    setExistingMembers([]);
    setDecisions(emptyManualResolutionDecisions());
    setBulkClaims({});
    setBulkUndo(null);
    setFilter("all");
    setResult(null);
    setLiveOutcome(null);
    setDryRunAcknowledged(false);
    setTestLiveConfirmation("");
    liveRunIdRef.current = null;
    livePayloadRef.current = null;
    invalidateReviewedPlan();
    setConfirmClose(false);
  }

  async function submitManagerLiveImport() {
    if (!managerLiveAvailable) {
      setLiveOutcome({
        kind: "closed_gate",
        message: IMPORT_UNAVAILABLE_MESSAGE,
        runId: liveRunIdRef.current,
      });
      setStep("result");
      return;
    }
    if (confirmLockRef.current || busy) return;
    if (testLiveConfirmation.trim() !== MANAGER_LIVE_CONFIRMATION) {
      setError(`Type ${MANAGER_LIVE_CONFIRMATION} before LIVE Import.`);
      return;
    }
    const fingerprint = canonicalFingerprintRef.current;
    const reviewed = reviewedPlanRef.current;
    if (fingerprint == null || reviewed == null) {
      setError("Run the dry-run for this plan before LIVE Import.");
      return;
    }
    if (!resolution.admitPayload) {
      setError(resolution.publicMessage);
      return;
    }
    const sanitized = clearIneligibleImportSelection(rows);
    const payload = importRequestJson(sanitized, canonicalFingerprintRef.current);
    if (
      !livePlanMatchesReviewedPlan({
        reviewedJson: reviewed,
        liveJson: payload,
        fingerprint,
      })
    ) {
      invalidateReviewedPlan();
      setError("This plan changed after the dry-run. Review it again.");
      return;
    }
    const decision = decideLiveSubmit({
      writesEnabled: true,
      inFlight: confirmLockRef.current || busy,
      runId: livePayloadRef.current === payload ? liveRunIdRef.current : null,
      createRunId: createLiveRunId,
    });
    if (decision.action !== "submit") return;
    liveRunIdRef.current = decision.runId;
    livePayloadRef.current = payload;
    confirmLockRef.current = true;
    setBusy(true);
    setError(null);
    try {
      if (sanitized !== rows) setRows(sanitized);
      const response = await runMemberImportLive(
        payload,
        decision.runId,
        testLiveConfirmation.trim()
      );
      const presentation = interpretLiveImportResponse(response, decision.runId);
      setResult(null);
      setLiveOutcome(presentation);
      if (
        presentation.kind === "closed_gate" ||
        presentation.kind === "rejected"
      ) {
        setError(presentation.message);
      }
      setStep("result");
    } catch {
      const presentation = interpretLiveImportResponse(null, decision.runId);
      setResult(null);
      setLiveOutcome(presentation);
      setStep("result");
    } finally {
      confirmLockRef.current = false;
      setBusy(false);
    }
  }

  function leaveWizard() {
    handleStartOver();
    window.location.assign("/dashboard/members");
  }

  const hasNameMapping = Boolean(mapping.last_name || mapping.first_name);
  const mappingConflicts = columnMappingConflicts(mapping);
  const selectedCount = rows.filter((row) => row.selected).length;
  const eligibleCount = rows.filter((row) => isMemberImportRowEligible(row)).length;
  const previewBlockReason =
    rosterCheck === "checking"
      ? "Checking this file against the club roster for duplicates."
      : rosterCheck === "failed"
        ? error ?? "Duplicate check did not finish, so Next stays off."
        : rosterCheck !== "ready"
          ? "Preview is not ready for this file yet."
          : rows.length === 0
            ? "This file has no rows to preview."
            : eligibleCount === 0
              ? `Next stays off because no row can be imported. ${rows
                  .slice(0, 4)
                  .map((row) => {
                    const name =
                      [row.mapped.last_name, row.mapped.first_name]
                        .filter(Boolean)
                        .join(" ") || `Row ${row.rowNumber}`;
                    return `${name}: ${rowNavigationBlock(row)}`;
                  })
                  .join(" ")}`
              : selectedCount === 0
                ? "Select at least one eligible row to continue."
                : null;
  const reviewReady = Boolean(
    resolution.admitPayload && resolution.counts.finalMemberCandidateCount > 0
  );
  const canNext =
    !busy &&
    (step === "upload"
      ? Boolean(sheet)
      : step === "mapping"
        ? Boolean(
            sheet &&
              sheet.rowCount > 0 &&
              hasNameMapping &&
              mappingConflicts.size === 0
          )
        : step === "preview"
          ? previewBlockReason === null
          : step === "review"
            ? reviewReady
            : step === "confirm"
              ? dryRunAcknowledged && reviewReady
              : step === "result");

  function goBack() {
    if (busy || stepIndex <= 0) return;
    if (step === "confirm") {
      setDryRunAcknowledged(false);
      setTestLiveConfirmation("");
    }
    setStep(STEP_ORDER[stepIndex - 1]);
  }

  function goNext() {
    if (!canNext || busy) return;
    if (step === "upload") {
      setStep("mapping");
      return;
    }
    if (step === "mapping") {
      void handleMappingContinue();
      return;
    }
    if (step === "preview") {
      handlePreviewContinue();
      return;
    }
    if (step === "review") {
      setStep("confirm");
      return;
    }
    if (step === "confirm") {
      void handleConfirm();
      return;
    }
    leaveWizard();
  }

  function requestClose() {
    if (busy) return;
    if (confirmClose) {
      setConfirmClose(false);
      return;
    }
    if (sheet || step !== "upload") {
      setConfirmClose(true);
      return;
    }
    leaveWizard();
  }

  const nextLabel =
    step === "result" ? "Finish" : step === "confirm" ? "Run dry-run" : "Next";

  return (
    <ImportWizardFrame
      step={step}
      busy={busy}
      canNext={canNext}
      nextLabel={nextLabel}
      confirmClose={confirmClose}
      onBack={goBack}
      onCancel={requestClose}
      onNext={goNext}
      onStay={() => setConfirmClose(false)}
      onConfirmClose={() => {
        if (busy || confirmLockRef.current) return;
        leaveWizard();
      }}
      subtitle={
        step === "result"
          ? liveOutcome?.kind === "persisted"
            ? "The server confirmed this import was saved."
            : liveOutcome
              ? "This is not a successful import."
              : undefined
          : undefined
      }
    >
    <div className="flex flex-col gap-6">
      {error && step !== "upload" ? (
        <ModuleAlert tone="danger">{error}</ModuleAlert>
      ) : null}

      {step === "upload" ? (
        <ImportUploadStep
          busy={busy}
          error={error}
          fileName={fileName}
          onFileSelected={handleFileSelected}
        />
      ) : null}

      {step === "mapping" && sheet ? (
        <ImportMappingStep
          sheet={sheet}
          mapping={mapping}
          onChange={(next) => {
            invalidateReviewedPlan();
            setMapping(next);
          }}
          onContinue={handleMappingContinue}
          onBack={() => setStep("upload")}
          busy={busy}
          hideActions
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
          hideActions
          fileName={fileName}
          blockReason={previewBlockReason}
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
          hideActions
        />
      ) : null}

      {step === "confirm" ? (
        <>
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
          hideActions
          clubName={clubName}
          testLiveWritesEnabled={liveControlEnabled}
          managerImportEnabled={managerImportEnabled}
          testLiveConfirmation={testLiveConfirmation}
          onTestLiveConfirmationChange={setTestLiveConfirmation}
          onTestLiveImport={() => {
            void handleLiveImport();
          }}
          actionsLocked={confirmClose}
        />
        <label className="flex items-start gap-3 rounded-2xl border border-panel bg-panel px-4 py-3 text-sm text-content">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4"
            checked={dryRunAcknowledged}
            onChange={(event) => setDryRunAcknowledged(event.target.checked)}
          />
          <span>
            {managerImportEnabled
              ? "I have checked this summary and want to run the dry-run. LIVE Import is confirmed separately after this dry-run."
              : testLiveWritesEnabled
                ? "I have checked this summary and want to run the dry-run. TEST-ONLY live import uses the separate button."
                : "I have checked this summary and want to run the dry-run. Live import stays off."}
          </span>
        </label>
        </>
      ) : null}

      {step === "result" && (result || liveOutcome) ? (
        <ImportResultStep
          result={result}
          liveOutcome={liveOutcome}
          onRetryLiveImport={() => {
            void (async () => {
              const runId = liveRunIdRef.current;
              if (!runId) return;
              setBusy(true);
              setError(null);
              try {
                const checked = await reconcileMemberImportRun(runId);
                if (checked.ok === true) {
                  setLiveOutcome({
                    kind: "persisted",
                    message: checked.message,
                    runId: checked.runId,
                    importedCount: checked.importedCount,
                  });
                } else if (
                  checked.code === "not_found" ||
                  checked.code === "unavailable"
                ) {
                  await submitManagerLiveImport();
                } else {
                  setLiveOutcome({
                    kind:
                      checked.code === "database_emergency_stop"
                        ? "closed_gate"
                        : "failed",
                    message: checked.message,
                    runId,
                  });
                }
              } finally {
                setBusy(false);
              }
            })();
          }}
          onStartOver={handleStartOver}
          onBackToResolution={() => setStep("review")}
          onReturnToConfirmation={() => setStep("confirm")}
          managerImportEnabled={managerImportEnabled}
          managerConfirmation={testLiveConfirmation}
          onManagerConfirmationChange={setTestLiveConfirmation}
          managerPlanReady={
            canonicalFingerprintRef.current != null &&
            reviewedPlanRef.current != null
          }
          managerLiveAvailable={managerLiveAvailable}
          onManagerLiveImport={() => {
            void handleLiveImport();
          }}
          busy={busy}
          hideActions
          onDownloadExecutionReport={() => {
            void (async () => {
              try {
                setError(null);
                if (liveOutcome?.kind === "persisted" && liveOutcome.runId) {
                  downloadLiveImportSummary({
                    runId: liveOutcome.runId,
                    importedCount: liveOutcome.importedCount ?? null,
                  });
                  return;
                }
                if (!result) return;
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
    </ImportWizardFrame>
  );
}
