"use client";

import { useMemo, useState, useTransition } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  COACH_TERMINOLOGY_KEYS,
  coachTerminologyPresetLabel,
  resolveCoachTerminology,
  type CoachTerminologyKey,
} from "@/app/dashboard/coaches/_lib/coach-terminology";
import {
  restoreDefaultClubCoachTerminologyAction,
  saveClubCoachTerminologyAction,
} from "@/app/dashboard/settings/_lib/terminology-actions";

export default function OrganizationTerminologyForm({
  initialTerminology,
}: {
  initialTerminology: CoachTerminologyKey;
}) {
  const [saved, setSaved] = useState(initialTerminology);
  const [selected, setSelected] = useState(initialTerminology);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const preview = useMemo(
    () => resolveCoachTerminology(selected, "en"),
    [selected]
  );

  function save(next: CoachTerminologyKey) {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      const result = await saveClubCoachTerminologyAction(next);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const key = result.coachTerminology as CoachTerminologyKey;
      setSaved(key);
      setSelected(key);
      setMessage(result.message);
    });
  }

  return (
    <div className="space-y-6">
      <label className="block">
        <span className={ui.label}>Staff terminology</span>
        <select
          className={ui.input}
          value={selected}
          disabled={isPending}
          onChange={(event) => {
            setSelected(event.target.value as CoachTerminologyKey);
            setMessage(null);
            setError(null);
          }}
        >
          {COACH_TERMINOLOGY_KEYS.map((key) => (
            <option key={key} value={key}>
              {coachTerminologyPresetLabel(key, "en")}
            </option>
          ))}
        </select>
        <span className="mt-2 block text-sm text-content-subtle">
          Choose the terminology your organization uses for coaches, instructors,
          teachers, mentors or other staff who lead activities.
        </span>
      </label>

      <div className="rounded-2xl border border-panel bg-panel-inset p-4">
        <p className="text-sm font-semibold text-heading">Preview</p>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-content-muted">Navigation label</dt>
            <dd className="mt-1 font-semibold text-heading">{preview.nav}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">Add action</dt>
            <dd className="mt-1 font-semibold text-heading">{preview.add}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">Profile title</dt>
            <dd className="mt-1 font-semibold text-heading">{preview.profileTitle}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">Availability title</dt>
            <dd className="mt-1 font-semibold text-heading">{preview.availabilityTitle}</dd>
          </div>
          <div>
            <dt className="text-sm text-content-muted">Compensation title</dt>
            <dd className="mt-1 font-semibold text-heading">{preview.compensationTitle}</dd>
          </div>
        </dl>
      </div>

      {message ? (
        <p className="text-sm text-success" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={ui.btnPrimary}
          disabled={isPending || selected === saved}
          onClick={() => save(selected)}
        >
          Save
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          disabled={isPending || selected === saved}
          onClick={() => {
            setSelected(saved);
            setMessage(null);
            setError(null);
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          disabled={isPending || saved === "coach"}
          onClick={() => {
            if (!window.confirm("Restore the default Coach terminology?")) return;
            startTransition(async () => {
              const result = await restoreDefaultClubCoachTerminologyAction();
              if (!result.ok) {
                setError(result.message);
                return;
              }
              setSaved("coach");
              setSelected("coach");
              setMessage("Default Coach terminology restored.");
            });
          }}
        >
          Restore Default
        </button>
      </div>
    </div>
  );
}
