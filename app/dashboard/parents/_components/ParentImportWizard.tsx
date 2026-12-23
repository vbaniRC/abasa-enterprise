"use client";

import { useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  confirmParentImport,
  dryRunParentImport,
  inspectParentImport,
  previewParentImport,
} from "@/app/dashboard/parents/_lib/parent-import-actions";
import type {
  ParentImportColumnInspection,
  ParentImportMapping,
  ParentImportTarget,
} from "@/app/dashboard/parents/_lib/parent-import-parse";
import type {
  ParentImportPreview,
  ParentImportResolution,
  ParentImportRowInput,
  ParentSlotResolution,
} from "@/app/dashboard/parents/_lib/parent-import-plan";

type ClubChild = { id: number; firstName: string; lastName: string };

const TARGET_OPTIONS: Array<{ value: ParentImportTarget; label: string }> = [
  { value: "childExternalCode", label: "Child code" },
  { value: "childSurnameFirstName", label: "Child name, surname first" },
  { value: "childFullName", label: "Child name, given name first" },
  { value: "childFirstName", label: "Child first name" },
  { value: "childLastName", label: "Child last name" },
  { value: "childEmail", label: "Child email" },
  { value: "childPhone", label: "Child phone" },
  { value: "childOib", label: "Child OIB" },
  { value: "parent1FullName", label: "Parent 1 full name" },
  { value: "parent1SurnameFirstName", label: "Parent 1 name, surname first" },
  { value: "parent1Email", label: "Parent contact email" },
  { value: "parent1Phone", label: "Parent contact phone" },
  { value: "parent1Relationship", label: "Parent 1 relationship" },
  { value: "parent2FullName", label: "Parent 2 full name" },
  { value: "parent2SurnameFirstName", label: "Parent 2 name, surname first" },
  { value: "parent2Email", label: "Parent 2 email" },
  { value: "parent2Phone", label: "Parent 2 phone" },
  { value: "parent2Relationship", label: "Parent 2 relationship" },
  { value: "skip", label: "Skip column" },
];

function contactTarget(
  headerKind: "email" | "phone",
  choice: "parent" | "child" | "skip"
): ParentImportTarget {
  if (choice === "skip") {
    return "skip";
  }

  if (headerKind === "email") {
    return choice === "parent" ? "parent1Email" : "childEmail";
  }

  return choice === "parent" ? "parent1Phone" : "childPhone";
}

function contactChoice(target: ParentImportTarget | undefined): string {
  if (target === "parent1Email" || target === "parent1Phone") {
    return "parent";
  }

  if (target === "childEmail" || target === "childPhone") {
    return "child";
  }

  if (target === "skip") {
    return "skip";
  }

  return "";
}

function headerKind(header: string): "email" | "phone" {
  const normalized = header.trim().toLowerCase();
  return normalized.includes("mail") ? "email" : "phone";
}

function missingData(preview: ParentImportPreview) {
  const items: string[] = [];

  for (const row of preview.rows) {
    if (row.childStatus === "invalid" || row.conflicts.includes("Child identification is missing.")) {
      items.push(`Row ${row.rowNumber}: child identification is missing.`);
    } else if (row.childStatus === "unmatched") {
      items.push(`Row ${row.rowNumber}: child was not matched.`);
    } else if (row.childStatus === "ambiguous") {
      items.push(`Row ${row.rowNumber}: more than one child matches.`);
    }

    if (row.conflicts.includes("Parent details are missing.")) {
      items.push(`Row ${row.rowNumber}: parent details are missing.`);
    }

    for (const slot of row.parents) {
      if (!slot.empty && slot.invalid) {
        items.push(`Row ${row.rowNumber}: Parent ${slot.slot}: ${slot.invalid}`);
      }
    }
  }

  return items;
}

export function ParentImportWizard() {
  const [file, setFile] = useState<File | null>(null);
  const [columns, setColumns] = useState<ParentImportColumnInspection[]>([]);
  const [mapping, setMapping] = useState<ParentImportMapping>({});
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

  function updateParentChoice(
    rowNumber: number,
    slot: 1 | 2,
    patch: Partial<ParentSlotResolution>
  ) {
    const current = resolutionFor(rowNumber);
    const existing = (slot === 1 ? current.parent1 : current.parent2) ?? {};
    updateResolution(rowNumber, slot === 1 ? { parent1: { ...existing, ...patch } } : { parent2: { ...existing, ...patch } });
  }

  function earlierParentChoices(rowNumber: number, slotNumber: 1 | 2) {
    if (!preview) {
      return [];
    }

    const choices: Array<{ rowNumber: number; slot: 1 | 2; label: string }> = [];

    for (const row of preview.rows) {
      if (row.rowNumber > rowNumber) {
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

        if (row.rowNumber === rowNumber && (slotNumber !== 2 || slot.slot !== 1)) {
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

  function clearParsedImport() {
    setPreview(null);
    setRows([]);
    setResolutions([]);
    setDryRun(null);
  }

  function clearImportFile() {
    setFile(null);
    setColumns([]);
    setMapping({});
    clearParsedImport();
  }

  function updateMapping(columnIndex: number, target: ParentImportTarget) {
    setMapping((current) => ({
      ...current,
      [String(columnIndex)]: target,
    }));
    clearParsedImport();
  }

  async function inspectFile(selected: File) {
    const formData = new FormData();
    formData.set("file", selected);

    try {
      const result = await inspectParentImport(formData);
      if (result.ok === false) {
        clearImportFile();
        setMessage(result.message);
        return;
      }

      setFile(selected);
      setColumns(result.columns);
      setMapping(result.mapping);
      clearParsedImport();
      setMessage(null);
    } catch {
      clearImportFile();
      setMessage("The Excel file could not be read.");
    }
  }

  async function runPreview() {
    if (!file) {
      setMessage("Choose an Excel file.");
      return;
    }

    const formData = new FormData();
    formData.set("file", file);
    formData.set("mapping", JSON.stringify(mapping));

    try {
      const result = await previewParentImport(formData);
      if (result.ok === false) {
        setPreview(null);
        setMessage(result.message);
        return;
      }

      setPreview(result.preview);
      setRows(result.rows);
      setColumns(result.columns);
      setMapping(result.mapping);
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
    } catch {
      setPreview(null);
      setMessage("Preview failed. Nothing was saved.");
    }
  }

  const gaps = preview ? missingData(preview) : [];
  const unknownColumns = columns.filter((column) => !column.recognized);

  return (
    <div className="space-y-6">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const selected = new FormData(event.currentTarget).get("file");
          if (!(selected instanceof File) || selected.size === 0) {
            setMessage("Choose an Excel file.");
            return;
          }
          void inspectFile(selected);
        }}
      >
        <label className={ui.label} htmlFor="parent-import-file">
          Step 1: Upload Excel
        </label>
        <input id="parent-import-file" name="file" type="file" accept=".xlsx" className={ui.input} />
        <button type="submit" className={ui.btnPrimary}>
          Read columns
        </button>
      </form>

      {columns.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-heading">Step 2: Recognized columns</h2>
          <p className="text-sm text-content-muted">
            Review the mapping before preview. Telefon and E-mail stay unassigned until you choose
            parent contact, child contact, or skip.
          </p>
          {unknownColumns.length > 0 ? (
            <p className="text-sm text-content-muted">
              Unrecognized columns: {unknownColumns.map((column) => column.header).join(", ")}.
              They stay skipped unless you map them.
            </p>
          ) : null}
          <div className="space-y-3">
            {columns.map((column) => {
              const target = mapping[String(column.index)] ?? column.suggested;
              return (
                <label key={column.index} className="block space-y-1 text-sm">
                  <span className="font-medium text-heading">
                    {column.header}
                    {column.recognized ? "" : " (unrecognized)"}
                  </span>
                  {column.contactChoiceRequired ? (
                    <select
                      className={ui.input}
                      value={contactChoice(target)}
                      onChange={(event) => {
                        const choice = event.target.value;
                        if (choice !== "parent" && choice !== "child" && choice !== "skip") {
                          updateMapping(column.index, "choose");
                          return;
                        }
                        updateMapping(
                          column.index,
                          contactTarget(headerKind(column.header), choice)
                        );
                      }}
                    >
                      <option value="">Choose contact owner</option>
                      <option value="parent">Parent contact</option>
                      <option value="child">Child contact</option>
                      <option value="skip">Skip column</option>
                    </select>
                  ) : (
                    <select
                      className={ui.input}
                      value={target}
                      onChange={(event) =>
                        updateMapping(column.index, event.target.value as ParentImportTarget)
                      }
                    >
                      {TARGET_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              );
            })}
          </div>
          <button type="button" className={ui.btnPrimary} onClick={() => void runPreview()}>
            Preview
          </button>
        </section>
      ) : null}

      {preview ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-heading">Step 3: Preview</h2>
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
          {gaps.length > 0 ? (
            <div className="space-y-1">
              <p className="text-sm font-medium text-heading">Missing or unmatched data</p>
              {gaps.map((item) => (
                <p key={item} className="text-sm text-content-muted">
                  {item}
                </p>
              ))}
            </div>
          ) : (
            <p className="text-sm text-content-muted">No missing child or parent data.</p>
          )}

          <h2 className="text-lg font-semibold text-heading">Step 4: Resolve</h2>
          {preview.rows.map((row) => {
            const resolution = resolutionFor(row.rowNumber);
            const childOptions =
              row.childCandidates.length > 0 ? row.childCandidates : clubChildren;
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
                  const reuseChoices = earlierParentChoices(row.rowNumber, slot.slot);
                  return (
                    <div key={slot.slot} className="mt-3 space-y-2">
                      <p className="text-sm">
                        Parent {slot.slot}: {slot.fullName || "Incomplete"} {slot.invalid ? `— ${slot.invalid}` : ""}
                      </p>
                      <p className="text-sm text-content-muted">
                        {slot.identityKind === "existing"
                          ? "Existing parent"
                          : slot.identityKind === "possible_duplicate"
                            ? "Possible duplicate"
                            : slot.identityKind === "identity_conflict"
                              ? "Identity conflict"
                              : "New parent"}
                        {slot.earlierRows.length > 0
                          ? `. Parent from row ${slot.earlierRows[0]?.rowNumber}`
                          : ""}
                      </p>
                      {slot.emailMatches.length > 0 ? (
                        <p className="text-sm text-content-muted">
                          Use existing parent: {slot.emailMatches.map((parent) => `${parent.firstName} ${parent.lastName}`).join(", ")}
                        </p>
                      ) : null}
                      {slot.phoneMatches.length > 0 && slot.emailMatches.length === 0 ? (
                        <p className="text-sm text-content-muted">
                          Possible duplicate by phone: {slot.phoneMatches.map((parent) => `${parent.firstName} ${parent.lastName}`).join(", ")}. A shared family phone is not proof of the same person.
                        </p>
                      ) : null}
                      <p className="text-sm text-content-muted">
                        Original name: {slot.fullName || "Incomplete"}
                      </p>
                      {slot.needsNameResolution ? (
                        <div className="space-y-2">
                          {slot.nameCandidates.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                              {slot.nameCandidates.map((candidate) => (
                                <button
                                  key={`${candidate.order}:${candidate.firstName}:${candidate.lastName}`}
                                  type="button"
                                  className={ui.btnSecondary}
                                  onClick={() =>
                                    updateParentChoice(row.rowNumber, slot.slot, {
                                      firstName: candidate.firstName,
                                      lastName: candidate.lastName,
                                      nameConfirmed: false,
                                    })
                                  }
                                >
                                  {candidate.order === "surname-first"
                                    ? `Surname first: ${candidate.lastName} ${candidate.firstName}`
                                    : `Given name first: ${candidate.firstName} ${candidate.lastName}`}
                                </button>
                              ))}
                            </div>
                          ) : null}
                          <label className="block space-y-1 text-sm">
                            <span>Parent first name</span>
                            <input
                              className={ui.input}
                              value={choice?.firstName ?? ""}
                              onChange={(event) =>
                                updateParentChoice(row.rowNumber, slot.slot, {
                                  firstName: event.target.value,
                                  nameConfirmed: false,
                                })
                              }
                            />
                          </label>
                          <label className="block space-y-1 text-sm">
                            <span>Parent last name</span>
                            <input
                              className={ui.input}
                              value={choice?.lastName ?? ""}
                              onChange={(event) =>
                                updateParentChoice(row.rowNumber, slot.slot, {
                                  lastName: event.target.value,
                                  nameConfirmed: false,
                                })
                              }
                            />
                          </label>
                          <label className="flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={Boolean(choice?.nameConfirmed)}
                              onChange={(event) =>
                                updateParentChoice(row.rowNumber, slot.slot, {
                                  nameConfirmed: event.target.checked,
                                })
                              }
                            />
                            Confirm corrected parent name
                          </label>
                        </div>
                      ) : null}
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
                          let next: Partial<ParentSlotResolution>;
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
                          } else if (value.startsWith("link:")) {
                            next = { action: "link", parentId: Number(value.replace("link:", "")) };
                          } else {
                            next = { action: undefined };
                          }
                          updateParentChoice(row.rowNumber, slot.slot, next);
                        }}
                      >
                        <option value="">Choose an action</option>
                        <option value="create">Create a new parent</option>
                        <option value="skip">Skip</option>
                        {slot.existingCandidates.map((parent) => (
                          <option key={parent.id} value={`link:${parent.id}`}>
                            Use existing parent: {parent.firstName} {parent.lastName}
                          </option>
                        ))}
                        {reuseChoices.map((item) => (
                          <option key={`${item.rowNumber}:${item.slot}`} value={`reuse:${item.rowNumber}:${item.slot}`}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      {choice?.action === "create" &&
                      (slot.phoneMatches.length > 0 || slot.earlierRows.some((item) => item.reason === "phone")) ? (
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={Boolean(choice.sharedContactConfirmed)}
                            onChange={(event) =>
                              updateParentChoice(row.rowNumber, slot.slot, {
                                sharedContactConfirmed: event.target.checked,
                              })
                            }
                          />
                          Resolve identity: these are different people who share this phone
                        </label>
                      ) : null}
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
                  const summary = result.summary;
                  setDryRun(
                    `Dry run only. New parents: ${summary.newParents}. New links: ${summary.newLinks}. Reused parents: ${summary.reusedParents}. Nothing was saved.`
                  );
                }).catch(() => {
                  setDryRun("Dry run failed. Nothing was saved.");
                });
              }}
            >
              Step 5: Dry run
            </button>
            <button
              type="button"
              className={ui.btnPrimary}
              disabled={!canConfirm}
              onClick={() => {
                void confirmParentImport({ rows, resolutions }).then((result) => {
                  setMessage(result.message);
                }).catch(() => {
                  setMessage("Import was not saved.");
                });
              }}
            >
              Step 6: Confirm import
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

      {message ? (
        <p className="text-sm text-content-muted" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
