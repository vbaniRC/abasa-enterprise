"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpTrayIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from "@heroicons/react/24/outline";
import clsx from "clsx";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  buildDemo,
  MEMBER_FIELDS,
  type ColumnMapping,
  type DemoModel,
  type DuplicateDecision,
  type FieldKey,
} from "@/app/dashboard/members/import-prototype/_lib/demo-data";
import {
  canAdvance,
  demonstrationStatus,
  duplicatesResolved,
  fieldsInConflict,
  isExcelFileName,
  mappingIssues,
  previewCounts,
  shouldConfirmCancel,
  summariseImport,
  WIZARD_STEPS,
  wizardProgressPercent,
  type ImportPhase,
  type WizardStep,
} from "@/app/dashboard/members/import-prototype/_lib/wizard-state";

const EMPTY_DUPLICATES =
  "No duplicates found. You're ready to continue.";

const FOCUSABLE =
  'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function footerButtonClass(disabled: boolean) {
  return clsx(
    "inline-flex w-full items-center justify-center rounded-full border px-3 py-3 text-sm font-semibold",
    disabled
      ? "cursor-not-allowed border-panel bg-panel-inset text-content-faint"
      : "border-panel text-content-muted hover:border-panel-strong hover:text-heading"
  );
}

type CloseReason = "cancel" | "finish";

export function ImportWizardPrototype({
  onClose,
  paceMs = 2800,
}: {
  onClose: (reason: CloseReason) => void;
  paceMs?: number;
}) {
  const titleId = useId();
  const subtitleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<WizardStep>(1);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileValid, setFileValid] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [demo, setDemo] = useState<DemoModel | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [previewConfirmed, setPreviewConfirmed] = useState(false);
  const [decisions, setDecisions] = useState<
    Partial<Record<string, DuplicateDecision>>
  >({});
  const [summaryConfirmed, setSummaryConfirmed] = useState(false);
  const [phase, setPhase] = useState<ImportPhase>("idle");
  const [demoProgress, setDemoProgress] = useState(0);
  const [confirmClose, setConfirmClose] = useState(false);

  const activeMapping = mapping ?? demo?.mapping ?? null;
  const issues = activeMapping ? mappingIssues(activeMapping) : [];
  const conflicted = activeMapping ? fieldsInConflict(activeMapping) : new Set<FieldKey>();
  const rows = demo?.rows ?? [];
  const duplicates = demo?.duplicates ?? [];
  const counts = previewCounts(rows);
  const summary = summariseImport(rows, duplicates, decisions);
  const advance = canAdvance({
    step,
    fileValid,
    mapping: activeMapping ?? {
      firstName: "",
      lastName: "",
      memberCode: "",
      dateOfBirth: "",
      email: "",
      phone: "",
    },
    previewConfirmed,
    duplicates,
    decisions,
    summaryConfirmed,
    phase,
  });
  const navigationLocked = phase === "running";
  const stepCopy = WIZARD_STEPS[step - 1];

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    headingRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    if (confirmClose) {
      dialogRef.current
        ?.querySelector<HTMLElement>("[data-confirm-stay]")
        ?.focus();
      return;
    }

    headingRef.current?.focus();
  }, [step, confirmClose]);

  useEffect(() => {
    if (step !== 6 || phase !== "running") {
      return;
    }

    if (paceMs <= 0) {
      setDemoProgress(1);
      setPhase("done");
      return;
    }

    const started = performance.now();
    const timer = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - started) / paceMs);
      setDemoProgress(progress);

      if (progress >= 1) {
        window.clearInterval(timer);
        setPhase("done");
      }
    }, 80);

    return () => window.clearInterval(timer);
  }, [paceMs, phase, step]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const dialog = dialogRef.current;

      if (!dialog) {
        return;
      }

      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => !element.hasAttribute("disabled")
      );

      if (items.length === 0) {
        event.preventDefault();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  function requestClose() {
    if (navigationLocked) {
      return;
    }

    if (confirmClose) {
      setConfirmClose(false);
      return;
    }

    if (phase === "done") {
      onClose("cancel");
      return;
    }

    if (
      shouldConfirmCancel({
        step,
        fileName,
        phase,
      })
    ) {
      setConfirmClose(true);
      return;
    }

    onClose("cancel");
  }

  function applyFile(nextFile: File | null) {
    if (!nextFile) {
      setFileName(null);
      setFileError(null);
      setFileValid(false);
      setDemo(null);
      setMapping(null);
      setPreviewConfirmed(false);
      setDecisions({});
      setSummaryConfirmed(false);
      setPhase("idle");
      setDemoProgress(0);
      return;
    }

    const valid = isExcelFileName(nextFile.name);
    const nextDemo = valid ? buildDemo(nextFile.name) : null;
    setFileName(nextFile.name);
    setFileValid(valid);
    setFileError(
      valid ? null : "Choose an Excel file ending in .xlsx or .xls."
    );
    setDemo(nextDemo);
    setMapping(nextDemo ? { ...nextDemo.mapping } : null);
    setPreviewConfirmed(false);
    setDecisions({});
    setSummaryConfirmed(false);
    setPhase("idle");
    setDemoProgress(0);
  }

  function onBrowse(event: ChangeEvent<HTMLInputElement>) {
    applyFile(event.target.files?.[0] ?? null);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    applyFile(event.dataTransfer.files?.[0] ?? null);
  }

  function updateMapping(key: FieldKey, value: string) {
    setMapping((current) => ({
      ...(current ?? demo?.mapping ?? {
        firstName: "",
        lastName: "",
        memberCode: "",
        dateOfBirth: "",
        email: "",
        phone: "",
      }),
      [key]: value,
    }));
    setPreviewConfirmed(false);
    setDecisions({});
    setSummaryConfirmed(false);
    setPhase("idle");
    setDemoProgress(0);
  }

  function chooseDecision(id: string, decision: DuplicateDecision) {
    setDecisions((current) => ({ ...current, [id]: decision }));
    setSummaryConfirmed(false);
    setPhase("idle");
    setDemoProgress(0);
  }

  function goBack() {
    if (step === 1 || navigationLocked) {
      return;
    }

    if (step === 6) {
      setPhase("idle");
      setDemoProgress(0);
    }

    setStep((current) => (current - 1) as WizardStep);
  }

  function goNext() {
    if (!advance || navigationLocked) {
      return;
    }

    if (step === 6) {
      onClose("finish");
      return;
    }

    if (step === 5) {
      setStep(6);
      setPhase("running");
      setDemoProgress(0);
      return;
    }

    setStep((current) => (current + 1) as WizardStep);
  }

  const nextLabel = step === 6 ? "Finish" : "Next";
  const dialog = (
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Close import wizard"
        className="absolute inset-0 bg-[rgb(2_6_23/0.72)] backdrop-blur-md"
        onClick={requestClose}
        tabIndex={-1}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        className="relative flex h-[100dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-panel bg-background text-content shadow-xl sm:h-[min(92dvh,52rem)] sm:max-w-5xl sm:rounded-3xl"
      >
        <header className="flex shrink-0 items-start gap-4 border-b border-panel px-5 py-5 sm:px-8">
          <div
            aria-hidden="true"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-base font-bold text-accent-strong"
          >
            A
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.22em] text-content-faint">
              Step {step} of {WIZARD_STEPS.length}
            </p>
            <h2
              id={titleId}
              ref={headingRef}
              tabIndex={-1}
              className="mt-1 text-2xl font-semibold tracking-tight text-heading outline-none sm:text-3xl"
            >
              Import Members
            </h2>
            <p id={subtitleId} className="mt-1 text-sm leading-6 text-content-muted">
              {stepCopy.subtitle}
            </p>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
          <div key={step} className="fade-in">
            {step === 1 ? (
              <UploadStep
                dragOver={dragOver}
                fileName={fileName}
                fileError={fileError}
                fileValid={fileValid}
                inputRef={fileInputRef}
                onBrowse={onBrowse}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                onClear={() => {
                  if (fileInputRef.current) {
                    fileInputRef.current.value = "";
                  }
                  applyFile(null);
                }}
              />
            ) : null}
            {step === 2 && activeMapping && demo ? (
              <MappingStep
                columns={demo.columns}
                mapping={activeMapping}
                issues={issues}
                conflicted={conflicted}
                onChange={updateMapping}
              />
            ) : null}
            {step === 3 && demo ? (
              <PreviewStep
                counts={counts}
                rows={demo.rows}
                confirmed={previewConfirmed}
                onConfirm={setPreviewConfirmed}
              />
            ) : null}
            {step === 4 && demo ? (
              <DuplicatesStep
                duplicates={duplicates}
                decisions={decisions}
                onDecide={chooseDecision}
              />
            ) : null}
            {step === 5 ? (
              <ConfirmStep
                summary={summary}
                confirmed={summaryConfirmed}
                onConfirm={setSummaryConfirmed}
              />
            ) : null}
            {step === 6 ? (
              <ResultStep
                progress={demoProgress}
                phase={phase}
                summary={summary}
              />
            ) : null}
          </div>
        </div>

        <footer className="shrink-0 border-t border-panel px-5 py-4 sm:px-8">
          <WizardProgress step={step} />
          {confirmClose ? (
            <div
              className="mt-4 rounded-2xl border border-warning/30 bg-warning/10 p-4"
              role="alertdialog"
              aria-label="Close the wizard"
            >
              <p className="text-sm font-semibold text-heading">
                Close the wizard?
              </p>
              <p className="mt-1 text-sm leading-6 text-content-muted">
                Your entries on this practice screen will be cleared.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-confirm-stay
                  className={ui.btnSecondary}
                  onClick={() => setConfirmClose(false)}
                >
                  Keep working
                </button>
                <button
                  type="button"
                  className={ui.btnDanger}
                  onClick={() => onClose("cancel")}
                >
                  Close wizard
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-3 gap-2">
              <button
                type="button"
                className={footerButtonClass(step === 1 || navigationLocked || phase === "done")}
                disabled={step === 1 || navigationLocked || phase === "done"}
                onClick={goBack}
              >
                Back
              </button>
              <button
                type="button"
                className={footerButtonClass(navigationLocked)}
                disabled={navigationLocked}
                onClick={requestClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className={
                  !advance || navigationLocked
                    ? footerButtonClass(true)
                    : clsx(ui.btnPrimary, "w-full px-3")
                }
                disabled={!advance || navigationLocked}
                onClick={goNext}
              >
                {navigationLocked ? "Working…" : nextLabel}
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(dialog, document.body);
}

function UploadStep({
  dragOver,
  fileName,
  fileError,
  fileValid,
  inputRef,
  onBrowse,
  onDragOver,
  onDragLeave,
  onDrop,
  onClear,
}: {
  dragOver: boolean;
  fileName: string | null;
  fileError: string | null;
  fileValid: boolean;
  inputRef: { current: HTMLInputElement | null };
  onBrowse: (event: ChangeEvent<HTMLInputElement>) => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  onClear: () => void;
}) {
  return (
    <div>
      <div
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={clsx(
          "rounded-3xl border border-dashed px-6 py-10 text-center transition",
          dragOver
            ? "border-accent bg-accent/10"
            : "border-panel-strong bg-panel-inset"
        )}
      >
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-chip text-accent-strong">
          <ArrowUpTrayIcon className="h-7 w-7" />
        </div>
        <h3 className="mt-5 text-xl font-semibold text-heading">
          Drop your Excel file here
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-content-muted">
          Use a .xlsx or .xls file. This practice keeps the file on your
          computer and fills the later steps with a sample roster.
        </p>
        <button
          type="button"
          className={clsx(ui.btnPrimary, "mt-6")}
          onClick={() => inputRef.current?.click()}
        >
          Browse files
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          tabIndex={-1}
          aria-label="Excel file"
          onChange={onBrowse}
        />
      </div>
      {fileName ? (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-panel bg-panel px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-heading">{fileName}</p>
            <p className={clsx("mt-1 text-xs", fileValid ? "text-success" : "text-danger")}>
              {fileValid ? "Excel file selected." : "This file cannot be used."}
            </p>
          </div>
          <button type="button" className={ui.btnSecondary} onClick={onClear}>
            Remove
          </button>
        </div>
      ) : (
        <p className="mt-4 text-sm text-content-subtle">
          Next stays off until an Excel file is selected.
        </p>
      )}
      {fileError ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {fileError}
        </p>
      ) : null}
    </div>
  );
}

function MappingStep({
  columns,
  mapping,
  issues,
  conflicted,
  onChange,
}: {
  columns: readonly string[];
  mapping: ColumnMapping;
  issues: string[];
  conflicted: Set<FieldKey>;
  onChange: (key: FieldKey, value: string) => void;
}) {
  return (
    <div>
      <p className="max-w-2xl text-sm leading-6 text-content-muted">
        These sample columns are suggested for you. Required details are
        marked. Each column can only be used once.
      </p>
      {issues.length > 0 ? (
        <ul role="alert" className="mt-4 space-y-1 rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm font-medium text-warning">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-success">All required columns look fine.</p>
      )}
      <div className="mt-5 grid gap-3">
        {MEMBER_FIELDS.map((field) => {
          const invalid = (field.required && !mapping[field.key]) || conflicted.has(field.key);
          const selectId = `map-${field.key}`;

          return (
              <div
                key={field.key}
                className={clsx(
                  "grid gap-2 rounded-2xl border bg-panel px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(14rem,1fr)] sm:items-center",
                  invalid ? "border-warning" : "border-panel"
                )}
              >
              <label htmlFor={selectId} className="text-sm font-semibold text-heading">
                {field.label}
                {field.required ? (
                  <span className="ml-2 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-warning">
                    Required
                  </span>
                ) : null}
              </label>
              <select
                id={selectId}
                className={clsx(
                  "mt-0 w-full rounded-2xl border bg-panel-inset px-4 py-2.5 text-sm text-heading focus:outline-none",
                  invalid
                    ? "border-warning ring-2 ring-warning/70"
                    : "border-panel focus:border-accent/60"
                )}
                value={mapping[field.key]}
                aria-invalid={invalid}
                onChange={(event) => onChange(field.key, event.target.value)}
              >
                <option value="">Choose a column</option>
                {columns.map((column) => (
                  <option key={column} value={column}>
                    {column}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PreviewStep({
  counts,
  rows,
  confirmed,
  onConfirm,
}: {
  counts: { total: number; ready: number; attention: number };
  rows: DemoModel["rows"];
  confirmed: boolean;
  onConfirm: (value: boolean) => void;
}) {
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Total rows" value={counts.total} />
        <Stat label="Valid rows" value={counts.ready} />
        <Stat label="Rows needing attention" value={counts.attention} />
      </div>
      <p className="mt-4 text-sm leading-6 text-content-muted">
        This is a sample roster, so you can practise the review. Your spreadsheet
        is not sent anywhere.
      </p>
      <div className="mt-4 overflow-x-auto rounded-3xl border border-panel">
        <table className="w-full min-w-[720px] text-left">
          <thead className="bg-panel-soft text-xs uppercase tracking-[0.16em] text-content-subtle">
            <tr>
              <th className="px-4 py-3 font-semibold">Name</th>
              <th className="px-4 py-3 font-semibold">Member code</th>
              <th className="px-4 py-3 font-semibold">Date of birth</th>
              <th className="px-4 py-3 font-semibold">Email</th>
              <th className="px-4 py-3 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-panel">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-4 py-3 text-sm font-medium text-heading">{row.name}</td>
                <td className="px-4 py-3 text-sm text-content">{row.memberCode}</td>
                <td className="px-4 py-3 text-sm text-content">{row.dateOfBirth}</td>
                <td className="px-4 py-3 text-sm text-content">{row.email}</td>
                <td className="px-4 py-3 text-sm">
                  <StatusPill tone={row.tone} label={row.note} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="mt-4 flex items-start gap-3 rounded-2xl border border-panel bg-panel px-4 py-3 text-sm text-content">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-[rgb(var(--color-accent))]"
          checked={confirmed}
          onChange={(event) => onConfirm(event.target.checked)}
        />
        <span>I have reviewed this preview.</span>
      </label>
      {confirmed ? null : (
        <p className="mt-3 text-sm text-content-subtle">
          Confirm the preview to continue.
        </p>
      )}
    </div>
  );
}

function DuplicatesStep({
  duplicates,
  decisions,
  onDecide,
}: {
  duplicates: DemoModel["duplicates"];
  decisions: Partial<Record<string, DuplicateDecision>>;
  onDecide: (id: string, decision: DuplicateDecision) => void;
}) {
  if (duplicates.length === 0) {
    return (
      <div className="rounded-3xl border border-success/25 bg-success/10 px-6 py-10 text-center">
        <CheckCircleIcon className="mx-auto h-10 w-10 text-success" />
        <p className="mt-4 text-lg font-semibold text-heading">{EMPTY_DUPLICATES}</p>
      </div>
    );
  }

  const unresolved = !duplicatesResolved(duplicates, decisions);

  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-content-muted">
        Choose one action for each person. You can still go back and change it.
      </p>
      {duplicates.map((item) => {
        const selected = decisions[item.id];

        return (
          <article key={item.id} className="rounded-3xl border border-panel bg-panel p-4 sm:p-5">
            <p className="text-base font-semibold text-heading">{item.incomingName}</p>
            <p className="mt-1 text-sm text-content-muted">{item.reason}</p>
            <p className="mt-3 text-sm text-content">
              In the file: {item.incomingDetail}
            </p>
            <fieldset className="mt-4">
              <legend className="sr-only">Decision for {item.incomingName}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                <DecisionOption
                  name={item.id}
                  value="import"
                  label="Import as new"
                  checked={selected === "import"}
                  onChange={() => onDecide(item.id, "import")}
                />
                <DecisionOption
                  name={item.id}
                  value="skip"
                  label="Skip"
                  checked={selected === "skip"}
                  onChange={() => onDecide(item.id, "skip")}
                />
                <DecisionOption
                  name={item.id}
                  value="review"
                  label="Review existing member"
                  checked={selected === "review"}
                  onChange={() => onDecide(item.id, "review")}
                />
              </div>
            </fieldset>
            {selected === "review" ? (
              <div className="mt-4 rounded-2xl border border-panel bg-panel-inset px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-content-faint">
                  Existing member
                </p>
                <p className="mt-2 text-sm font-semibold text-heading">{item.existingName}</p>
                <p className="mt-1 text-sm text-content-muted">{item.existingDetail}</p>
              </div>
            ) : null}
          </article>
        );
      })}
      {unresolved ? (
        <p className="text-sm text-warning">Choose an action for every person listed.</p>
      ) : (
        <p className="text-sm text-success">Every duplicate has a decision.</p>
      )}
    </div>
  );
}

function DecisionOption({
  name,
  value,
  label,
  checked,
  onChange,
}: {
  name: string;
  value: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label
      className={clsx(
        "flex cursor-pointer items-center justify-center rounded-full border px-3 py-3 text-center text-sm font-semibold transition",
        checked
          ? "border-transparent bg-[rgb(var(--color-cta))] text-[rgb(var(--color-cta-fg))]"
          : "border-panel text-content-muted hover:border-panel-strong hover:text-heading"
      )}
    >
      <input
        type="radio"
        className="sr-only"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
      />
      {label}
    </label>
  );
}

function ConfirmStep({
  summary,
  confirmed,
  onConfirm,
}: {
  summary: { ready: number; skipped: number; attention: number };
  confirmed: boolean;
  onConfirm: (value: boolean) => void;
}) {
  return (
    <div>
      <dl className="grid gap-3 sm:grid-cols-2">
        <SummaryItem label="Members ready to import" value={String(summary.ready)} />
        <SummaryItem label="Members skipped" value={String(summary.skipped)} />
        <SummaryItem label="Members requiring attention" value={String(summary.attention)} />
        <SummaryItem label="Import destination" value="Sample club directory" />
      </dl>
      <p className="mt-4 text-sm leading-6 text-content-muted">
        Destination is this practice screen only. No club records are changed.
      </p>
      <label className="mt-4 flex items-start gap-3 rounded-2xl border border-panel bg-panel px-4 py-3 text-sm text-content">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-[rgb(var(--color-accent))]"
          checked={confirmed}
          onChange={(event) => onConfirm(event.target.checked)}
        />
        <span>I have checked this summary and want to run the practice import.</span>
      </label>
      {confirmed ? null : (
        <p className="mt-3 text-sm text-content-subtle">
          Tick the confirmation to continue.
        </p>
      )}
    </div>
  );
}

function ResultStep({
  progress,
  phase,
  summary,
}: {
  progress: number;
  phase: ImportPhase;
  summary: { ready: number; skipped: number; attention: number };
}) {
  const done = phase === "done";
  const percent = Math.round(progress * 100);

  return (
    <div>
      <p className="text-sm font-semibold text-heading">Demonstration — nothing is saved</p>
      <p className="mt-1 text-sm text-content-muted" aria-live="polite">
        {demonstrationStatus(progress, done)}
      </p>
      <div
        className="mt-4 h-2 overflow-hidden rounded-full bg-panel-chip"
        role="progressbar"
        aria-label="Demonstration progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-150"
          style={{ width: `${percent}%` }}
        />
      </div>
      {done ? (
        <>
          <div className="mt-6 flex items-start gap-3 rounded-3xl border border-success/25 bg-success/10 px-4 py-4">
            <CheckCircleIcon className="mt-0.5 h-6 w-6 shrink-0 text-success" />
            <div>
              <p className="font-semibold text-heading">Practice import finished</p>
              <p className="mt-1 text-sm leading-6 text-content-muted">
                The sample directory is unchanged.
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Stat label="Imported" value={summary.ready} />
            <Stat label="Skipped" value={summary.skipped} />
            <Stat label="Errors" value={summary.attention} />
          </div>
        </>
      ) : (
        <p className="mt-4 flex items-center gap-2 text-sm text-content-subtle">
          <ExclamationTriangleIcon className="h-5 w-5 text-warning" />
          Navigation is paused while the demonstration runs.
        </p>
      )}
    </div>
  );
}

function WizardProgress({ step }: { step: WizardStep }) {
  const percent = wizardProgressPercent(step);

  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-xs font-medium text-content-subtle">
        <span>Wizard progress</span>
        <span>
          Step {step} of {WIZARD_STEPS.length}
        </span>
      </div>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel-chip"
        role="progressbar"
        aria-label="Wizard progress"
        aria-valuemin={1}
        aria-valuemax={WIZARD_STEPS.length}
        aria-valuenow={step}
        aria-valuetext={`Step ${step} of ${WIZARD_STEPS.length}, ${WIZARD_STEPS[step - 1].label}`}
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>
      <ol className="mt-3 hidden gap-2 sm:flex">
        {WIZARD_STEPS.map((item) => {
          const state = item.id === step ? "current" : item.id < step ? "done" : "upcoming";

          return (
            <li
              key={item.id}
              aria-current={item.id === step ? "step" : undefined}
              className={clsx(
                "flex-1 text-center text-[0.68rem] font-semibold uppercase tracking-[0.12em]",
                state === "current" && "text-heading",
                state === "done" && "text-accent-strong",
                state === "upcoming" && "text-content-faint"
              )}
            >
              {item.label}
            </li>
          );
        })}
      </ol>
      <div className="mt-3 sm:hidden">
        <p className="text-center text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-heading">
          {WIZARD_STEPS[step - 1].label}
        </p>
        <div className="mt-2 flex items-center justify-center gap-2" aria-hidden="true">
          {WIZARD_STEPS.map((item) => (
            <span
              key={item.id}
              className={clsx(
                "h-2 w-2 rounded-full",
                item.id === step && "bg-accent-strong",
                item.id < step && "bg-accent/70",
                item.id > step && "bg-white/20"
              )}
            />
          ))}
        </div>
      </div>
      <p className="sr-only">This indicator shows the wizard step, not a saved import.</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-panel bg-panel px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-content-faint">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold text-heading">{value}</p>
    </div>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-panel bg-panel px-4 py-4">
      <dt className="text-xs font-medium uppercase tracking-[0.16em] text-content-faint">
        {label}
      </dt>
      <dd className="mt-2 text-lg font-semibold text-heading">{value}</dd>
    </div>
  );
}

function StatusPill({ tone, label }: { tone: "ready" | "attention"; label: string }) {
  return (
    <span
      className={clsx(
        "inline-flex rounded-full border px-3 py-1 text-xs font-semibold",
        tone === "ready"
          ? "border-success/25 bg-success/10 text-success"
          : "border-warning/30 bg-warning/10 text-warning"
      )}
    >
      {label}
    </span>
  );
}
