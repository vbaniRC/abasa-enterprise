"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { createCoachLicenseAction } from "@/app/dashboard/coaches/_lib/coach-licenses-actions";
import { isFailure } from "@/app/dashboard/coaches/_lib/coach-input";

export function CoachLicenseForm({
  coaches,
  defaultCoachId,
}: {
  coaches: Array<{ id: string; name: string }>;
  defaultCoachId?: string;
}) {
  const staff = useCoachTerminology();
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedLicenseId, setSavedLicenseId] = useState<string | null>(null);

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onChange={() => {
        if (duplicate) setDuplicate(false);
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || savedLicenseId) return;
        setBusy(true);
        setMessage(null);
        const formData = new FormData(event.currentTarget);
        if (duplicate) {
          formData.set("confirmDuplicate", "true");
        }
        try {
        const result = await createCoachLicenseAction(formData);
        if (isFailure(result)) {
          setMessage(result.message);
          setDuplicate("code" in result && result.code === "duplicate");
          return;
        }
        if ("documentWarning" in result && result.documentWarning) {
          setSavedLicenseId(result.licenseId);
          setMessage(result.message);
          return;
        }
        router.push(`/dashboard/coaches/licenses/${result.licenseId}`);
        router.refresh();
        } catch {
          setMessage("The license could not be saved.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="text-sm text-content">
        {staff.singular}
        <select
          name="coachId"
          required
          defaultValue={defaultCoachId || ""}
          className={`${ui.input} mt-1`}
        >
          <option value="">{staff.select}</option>
          {coaches.map((coach) => (
            <option key={coach.id} value={coach.id}>
              {coach.name}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm text-content">
        License name
        <input name="name" required minLength={2} className={`${ui.input} mt-1`} />
      </label>
      <label className="text-sm text-content">
        License type
        <input name="licenseType" required minLength={2} className={`${ui.input} mt-1`} />
      </label>
      <label className="text-sm text-content">
        Issuing organization
        <input name="issuer" required minLength={2} className={`${ui.input} mt-1`} />
      </label>
      <label className="text-sm text-content">
        License number
        <input name="licenseNumber" className={`${ui.input} mt-1`} />
      </label>
      <label className="text-sm text-content">
        Issue date
        <input name="issueDate" type="date" required className={`${ui.input} mt-1`} />
      </label>
      <label className="text-sm text-content">
        Expiration date
        <input name="expirationDate" type="date" className={`${ui.input} mt-1`} />
      </label>
      <label className="text-sm text-content md:col-span-2">
        Notes
        <textarea name="notes" rows={3} className={`${ui.input} mt-1`} />
      </label>
      <label className="text-sm text-content md:col-span-2">
        Document attachment
        <input
          name="document"
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className={`${ui.input} mt-1`}
        />
      </label>
      {message ? <p className="text-sm text-danger md:col-span-2">{message}</p> : null}
      {savedLicenseId ? (
        <p className="text-sm md:col-span-2">
          <a href={`/dashboard/coaches/licenses/${savedLicenseId}`} className={ui.link}>
            Open the saved license
          </a>
        </p>
      ) : null}
      <div className="md:col-span-2">
        <button type="submit" disabled={busy || Boolean(savedLicenseId)} className={ui.btnPrimary}>
          {busy ? "Saving…" : duplicate ? "Save anyway" : "Save"}
        </button>
      </div>
    </form>
  );
}
