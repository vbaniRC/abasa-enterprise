"use client";

import { useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  confirmParentImport,
  dryRunParentImport,
  previewParentImport,
} from "@/app/dashboard/parents/_lib/parent-import-actions";
import type {
  ParentImportPreview,
  ParentImportResolution,
  ParentImportRowInput,
  ParentSlotResolution,
} from "@/app/dashboard/parents/_lib/parent-import-plan";

type ClubChild = { id: number; firstName: string; lastName: string };

export function ParentImportWizard() {
  const [preview, setPreview] = useState<ParentImportPreview | null>(null);
  const [rows, setRows] = useState<ParentImportRowInput[]>([]);
  const [clubChildren, setClubChildren] = useState<ClubChild[]>([]);
  const [canConfirm, setCanConfirm] = useState(false);
  const [resolutions, setResolutions] = useState<ParentImportResolution[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [dryRun, setDryRun] = useState<string | null>(null);

  function resolutionFor(rowNumber: number): ParentImportResolution {
    return resolutions.find((item) => item.rowNumber === rowNumber) ?? { rowNumber };
  }

  function updateResolution(rowNumber: number, patch: Partial<ParentImportResolution>) {
    setResolutions((current) => {
      const existing = current.find((item) => item.rowNumber === rowNumber) ?? { rowNumber };
      return [...current.filter((item) => item.rowNumber !== rowNumber), { ...existing, ...patch }];
    });
  }

  function earlierParentChoices(rowNumber: number) {
    if (!preview) {
      return [];
    }

    const choices: Array<{ rowNumber: number; slot: 1 | 2; label: string }> = [];

    for (const row of preview.rows) {
      if (row.rowNumber >= rowNumber) {
        break;
      }

      const resolution = resolutionFor(row.rowNumber);
      if (resolution.skipRow) {
        continue;
      }

      for (const slot of row.parents) {
        if (slot.empty) {
          continue;
        }

        const choice = slot.slot === 1 ? resolution.parent1 : resolution.parent2;
        if (!choice || choice.action === "skip") {
          continue;
        }

        choices.push({
          rowNumber: row.rowNumber,
          slot: slot.slot,
          label: `Use parent from row ${row.rowNumber}: ${slot.fullName}`,
        });
      }
    }

    return choices;
  }

  return (
    <div className="space-y-6">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const formData = new FormData(event.currentTarget);
          void previewParentImport(formData).then((result) => {
            if (result.ok === false) {
              setPreview(null);
              setMessage(result.message);
              return;
            }
            setPreview(result.preview);
            setRows(result.rows);
            setClubChildren(result.clubChildren);
            setCanConfirm(result.canConfirm);
            setResolutions(
              result.preview.rows.map((row) => ({
                rowNumber: row.rowNumber,
                memberId: row.matchedChild?.id,
              }))
            );
            setMessage(null);
            setDryRun(null);
          });
        }}
      >
        <label className={ui.label} htmlFor="parent-import-file">
          Step 1: Upload Excel
        </label>
        <input id="parent-import-file" name="file" type="file" accept=".xlsx" className={ui.input} />
        <button type="submit" className={ui.btnPrimary}>
          Preview
        </button>
      </form>

      {preview ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-heading">Step 2: Preview</h2>
          <ul className="grid gap-2 text-sm text-content-muted sm:grid-cols-2">
            <li>Processed rows: {preview.processedRows}</li>
            <li>Matched children: {preview.matchedChildren}</li>
            <li>Unmatched children: {preview.unmatchedChildren}</li>
            <li>New parent candidates: {preview.newParentCandidates}</li>
            <li>Existing parent candidates: {preview.existingParentCandidates}</li>
            <li>Possible duplicates: {preview.possibleDuplicates}</li>
            <li>Conflicts: {preview.conflicts}</li>
            <li>Invalid rows: {preview.invalidRows}</li>
          </ul>

          <h2 className="text-lg font-semibold text-heading">Step 3: Resolve</h2>
          {preview.rows.map((row) => {
            const resolution = resolutionFor(row.rowNumber);
            const childOptions =
              row.childCandidates.length > 0 ? row.childCandidates : clubChildren;
            const reuseChoices = earlierParentChoices(row.rowNumber);
            return (
              <article key={row.rowNumber} className="rounded-2xl border border-panel p-4">
                <p className="font-medium text-heading">
                  Row {row.rowNumber}: {row.childLabel}
                </p>
                <p className="text-sm text-content-muted">Child status: {row.childStatus}</p>
                {row.conflicts.map((conflict) => (
                  <p key={conflict} className="text-sm text-content-muted">
                    {conflict}
                  </p>
                ))}
                {row.childStatus !== "matched" ? (
                  <select
                    className={ui.input}
                    value={resolution.memberId ?? ""}
                    onChange={(event) =>
                      updateResolution(row.rowNumber, {
                        memberId: Number(event.target.value) || undefined,
                      })
                    }
                  >
                    <option value="">Confirm the correct child</option>
                    {childOptions.map((child) => (
                      <option key={child.id} value={child.id}>
                        {child.firstName} {child.lastName}
                      </option>
                    ))}
                  </select>
                ) : null}
                {row.parents.map((slot) => {
                  if (slot.empty) {
                    return null;
                  }
                  const choice = slot.slot === 1 ? resolution.parent1 : resolution.parent2;
                  return (
                    <div key={slot.slot} className="mt-3 space-y-2">
                      <p className="text-sm">
                        Parent {slot.slot}: {slot.fullName || "Incomplete"} {slot.invalid ? `— ${slot.invalid}` : ""}
                      </p>
                      <select
                        className={ui.input}
                        value={
                          choice?.action === "link"
                            ? `link:${choice.parentId ?? ""}`
                            : choice?.action === "reuse"
                              ? `reuse:${choice.fromRow ?? ""}:${choice.fromSlot ?? ""}`
                              : choice?.action ?? ""
                        }
                        onChange={(event) => {
                          const value = event.target.value;
                          let next: ParentSlotResolution;
                          if (value === "create") {
                            next = { action: "create" };
                          } else if (value === "skip") {
                            next = { action: "skip" };
                          } else if (value.startsWith("reuse:")) {
                            const [, fromRow, fromSlot] = value.split(":");
                            next = {
                              action: "reuse",
                              fromRow: Number(fromRow),
                              fromSlot: Number(fromSlot) === 2 ? 2 : 1,
                            };
                          } else {
                            next = { action: "link", parentId: Number(value.replace("link:", "")) };
                          }
                          updateResolution(
                            row.rowNumber,
                            slot.slot === 1 ? { parent1: next } : { parent2: next }
                          );
                        }}
                      >
                        <option value="">Choose an action</option>
                        <option value="create">Create a new parent</option>
                        <option value="skip">Skip</option>
                        {slot.existingCandidates.map((parent) => (
                          <option key={parent.id} value={`link:${parent.id}`}>
                            Select existing: {parent.firstName} {parent.lastName}
                          </option>
                        ))}
                        {reuseChoices.map((item) => (
                          <option key={`${item.rowNumber}:${item.slot}`} value={`reuse:${item.rowNumber}:${item.slot}`}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
                <label className="mt-3 flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={Boolean(resolution.skipRow)}
                    onChange={(event) =>
                      updateResolution(row.rowNumber, { skipRow: event.target.checked })
                    }
                  />
                  Skip this row
                </label>
              </article>
            );
          })}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={ui.btnSecondary}
              onClick={() => {
                void dryRunParentImport({ rows, resolutions }).then((result) => {
                  if (result.ok === false) {
                    setDryRun(result.message);
                    return;
                  }
                  const writes = result.writes;
                  setDryRun(
                    `Dry run only. ${writes.filter((write) => write.kind !== "skip").length} writes would be saved.`
                  );
                });
              }}
            >
              Step 4: Dry run
            </button>
            <button
              type="button"
              className={ui.btnPrimary}
              disabled={!canConfirm}
              onClick={() => {
                void confirmParentImport({ rows, resolutions }).then((result) => {
                  setMessage(result.message);
                });
              }}
            >
              Step 5: Confirm import
            </button>
          </div>
          {!canConfirm ? (
            <p className="text-sm text-content-muted">
              Confirmation stays closed until parent writes and the reviewed migration are enabled. Dry run does not write.
            </p>
          ) : null}
          {dryRun ? <p className="text-sm text-content-muted">{dryRun}</p> : null}
        </section>
      ) : null}

      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
    </div>
  );
}
