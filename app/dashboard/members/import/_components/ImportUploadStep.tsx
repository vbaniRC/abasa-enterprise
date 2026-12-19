"use client";

import { useId, useRef, useState } from "react";
import { DocumentArrowUpIcon } from "@heroicons/react/24/outline";

import { ModuleAlert, ui } from "@/app/dashboard/_components/ModuleShell";

type ImportUploadStepProps = {
  busy?: boolean;
  error?: string | null;
  fileName?: string | null;
  onFileSelected: (file: File) => void;
};

export function ImportUploadStep({
  busy = false,
  error = null,
  fileName: fileNameProp = null,
  onFileSelected,
}: ImportUploadStepProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [localFileName, setFileName] = useState<string | null>(null);
  const fileName = fileNameProp ?? localFileName;

  function handleChange(fileList: FileList | null) {
    const file = fileList?.[0];
    if (!file) return;
    setFileName(file.name);
    onFileSelected(file);
    // Allow re-selecting the same file after a failed parse.
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className={ui.kicker}>Step 1</p>
        <h3 className="mt-2 text-xl font-semibold text-heading">Upload file</h3>
        <p className="mt-2 text-sm leading-6 text-content-subtle">
          Choose a CSV or XLSX roster. Members Import 1.7 runs a dry-run until
          production writes are enabled.
        </p>
      </div>

      <div
        className="rounded-3xl border border-dashed border-panel-strong bg-panel-inset p-8 text-center"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (!busy) handleChange(event.dataTransfer.files);
        }}
      >
        <DocumentArrowUpIcon
          className="mx-auto h-10 w-10 text-accent-strong"
          aria-hidden="true"
        />
        <label htmlFor={inputId} className={`${ui.label} mt-4`}>
          Roster file
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          disabled={busy}
          onChange={(event) => handleChange(event.target.files)}
        />
        <div className="mt-4 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? "Reading file…" : "Choose file"}
          </button>
          {fileName ? (
            <p className="text-sm text-content-muted" aria-live="polite">
              Selected: {fileName}
            </p>
          ) : (
            <p className="text-sm text-content-faint">CSV preferred for dry-run</p>
          )}
        </div>
      </div>

      {error ? <ModuleAlert tone="danger">{error}</ModuleAlert> : null}
    </div>
  );
}
