"use client";

import { useEffect, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  loadSelectedRecipientLabels,
  searchCommunicationRecipients,
  type RecipientSearchHit,
} from "@/app/dashboard/communications/_lib/compose-actions";
import type { CommunicationsCopy } from "@/app/dashboard/communications/_lib/i18n";
import {
  emptyRecipientSelection,
  type RecipientSelection,
} from "@/app/dashboard/communications/_lib/recipients";
import { recipientSelectionActionLabel } from "@/app/dashboard/communications/_lib/recipient-ux";

const KINDS: Array<{
  kind: RecipientSearchHit["kind"];
  label: keyof CommunicationsCopy;
  placeholder: keyof CommunicationsCopy;
}> = [
  { kind: "member", label: "members", placeholder: "searchMembers" },
  { kind: "parent", label: "parents", placeholder: "searchParents" },
  { kind: "coach", label: "coaches", placeholder: "searchCoaches" },
  { kind: "group", label: "groups", placeholder: "searchGroups" },
  { kind: "program", label: "programs", placeholder: "searchPrograms" },
];

function selectionKey(kind: RecipientSearchHit["kind"]) {
  if (kind === "member") return "memberIds" as const;
  if (kind === "parent") return "parentIds" as const;
  if (kind === "coach") return "coachIds" as const;
  if (kind === "group") return "groupIds" as const;
  return "programIds" as const;
}

export function RecipientPicker({
  copy,
  selection,
  onChange,
}: {
  copy: CommunicationsCopy;
  selection: RecipientSelection;
  onChange: (selection: RecipientSelection) => void;
}) {
  const [kind, setKind] = useState<RecipientSearchHit["kind"]>("member");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<RecipientSearchHit[]>([]);
  const [labels, setLabels] = useState<RecipientSearchHit[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(() => {
      setBusy(true);
      void searchCommunicationRecipients({ kind, query }).then((result) => {
        if (cancelled) return;
        setHits(result.ok ? result.hits : []);
        setBusy(false);
      });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [kind, query]);

  useEffect(() => {
    let cancelled = false;
    void loadSelectedRecipientLabels(selection).then((result) => {
      if (!cancelled && result.ok) setLabels(result.hits);
    });
    return () => {
      cancelled = true;
    };
  }, [selection]);

  function selected(hit: RecipientSearchHit) {
    const key = selectionKey(hit.kind);
    const current = selection[key] as Array<string | number>;
    return current.map(String).includes(hit.id);
  }

  function toggle(hit: RecipientSearchHit) {
    const key = selectionKey(hit.kind);
    const current = [...(selection[key] as Array<string | number>)];
    const exists = current.map(String).includes(hit.id);
    const nextValues = exists
      ? current.filter((value) => String(value) !== hit.id)
      : [...current, hit.kind === "member" || hit.kind === "parent" ? Number(hit.id) : hit.id];
    onChange({
      ...selection,
      [key]: nextValues,
    });
  }

  const selectedCount =
    selection.memberIds.length +
    selection.parentIds.length +
    selection.coachIds.length +
    selection.groupIds.length +
    selection.programIds.length;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {KINDS.map((item) => (
          <button
            key={item.kind}
            type="button"
            className={kind === item.kind ? ui.btnPrimary : ui.btnSecondary}
            onClick={() => setKind(item.kind)}
          >
            {copy[item.label]}
          </button>
        ))}
      </div>
      <label className={ui.label}>
        {copy[KINDS.find((item) => item.kind === kind)?.placeholder ?? "search"]}
        <input
          className={ui.input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <p className="text-sm text-content-muted">
        {copy.selectedCount}: {selectedCount}
      </p>
      <label className="flex items-start gap-3 text-sm text-content">
        <input
          type="checkbox"
          className="mt-1"
          checked={selection.includeLinkedGuardians}
          onChange={(event) =>
            onChange({
              ...selection,
              includeLinkedGuardians: event.target.checked,
            })
          }
        />
        <span>{copy.includeGuardians}</span>
      </label>
      <div className="grid gap-2">
        {busy ? <p className="text-sm text-content-muted">{copy.loading}</p> : null}
        {hits.map((hit) => (
          <button
            key={`${hit.kind}-${hit.id}`}
            type="button"
            className={`${ui.btnSecondary} justify-between`}
            onClick={() => toggle(hit)}
          >
            <span>
              {hit.label}
              {hit.detail ? ` · ${hit.detail}` : ""}
            </span>
            <span>
              {recipientSelectionActionLabel(selected(hit), {
                select: copy.select,
                remove: copy.remove,
              })}
            </span>
          </button>
        ))}
      </div>
      {labels.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {labels.map((hit) => (
            <button
              key={`selected-${hit.kind}-${hit.id}`}
              type="button"
              className={ui.btnSecondary}
              onClick={() => toggle(hit)}
            >
              {hit.label} · {copy.remove}
            </button>
          ))}
        </div>
      ) : null}
      <button
        type="button"
        className={ui.link}
        onClick={() => onChange(emptyRecipientSelection())}
      >
        {copy.remove} {copy.recipients}
      </button>
    </div>
  );
}
