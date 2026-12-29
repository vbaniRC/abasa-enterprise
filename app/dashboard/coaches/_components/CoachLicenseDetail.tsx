"use client";

import { useCoachTerminology } from "@/app/dashboard/coaches/_components/CoachTerminologyProvider";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { ModuleCard, ui } from "@/app/dashboard/_components/ModuleShell";
import {
  archiveCoachLicenseAction,
  archiveCoachLicenseDocumentAction,
  attachCoachLicenseDocumentAction,
  createCoachLicenseDocumentUrl,
  renewCoachLicenseAction,
  replaceCoachLicenseDocumentAction,
  updateCoachLicenseAction,
  type CoachLicenseAuditRow,
  type CoachLicenseDocumentRow,
  type CoachLicenseRow,
} from "@/app/dashboard/coaches/_lib/coach-licenses-actions";
import { licenseStatusLabel } from "@/app/dashboard/coaches/_lib/coach-licenses";
import { isFailure } from "@/app/dashboard/coaches/_lib/coach-input";

export function CoachLicenseDetail({
  license,
  documents,
  audit,
}: {
  license: CoachLicenseRow & { notes: string | null };
  documents: CoachLicenseDocumentRow[];
  audit: CoachLicenseAuditRow[];
}) {
  const staff = useCoachTerminology();
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const renewing = useRef(false);
  const attaching = useRef(false);
  const archived = Boolean(license.archivedAt);

  async function openDocument(documentId: string, download: boolean) {
    const result = await createCoachLicenseDocumentUrl(documentId, download);
    if (isFailure(result)) {
      setMessage(result.message);
      return;
    }
    if (download) {
      const link = document.createElement("a");
      link.href = result.url;
      link.download = result.fileName;
      link.rel = "noopener";
      link.click();
      return;
    }
    window.open(result.url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="space-y-6">
      <ModuleCard title={license.name}>
        <dl className="grid gap-3 text-sm md:grid-cols-2">
          <div><dt className="text-content-muted">{staff.singular}</dt><dd>{license.coachName}</dd></div>
          <div><dt className="text-content-muted">Status</dt><dd>{licenseStatusLabel(license.status)}</dd></div>
          <div><dt className="text-content-muted">Type</dt><dd>{license.licenseType}</dd></div>
          <div><dt className="text-content-muted">Issuer</dt><dd>{license.issuer}</dd></div>
          <div><dt className="text-content-muted">License number</dt><dd>{license.licenseNumber || "—"}</dd></div>
          <div><dt className="text-content-muted">Issue date</dt><dd>{license.issueDate}</dd></div>
          <div><dt className="text-content-muted">Expiration date</dt><dd>{license.expirationDate || "No expiration"}</dd></div>
          <div><dt className="text-content-muted">Days until expiration</dt><dd>{license.daysUntilExpiration ?? "—"}</dd></div>
        </dl>
        {license.predecessorLicenseId ? (
          <p className="mt-3 text-sm text-content-muted">
            Renewal of a previous license record.
          </p>
        ) : null}
        {archived ? <p className="mt-3 text-sm text-warning">This license is archived.</p> : null}
        {license.status === "expiring_soon" && !archived ? (
          <p className="mt-3 text-sm text-warning">This license is approaching expiration.</p>
        ) : null}
        {license.notes ? <p className="mt-3 text-sm text-content">{license.notes}</p> : null}
      </ModuleCard>

      {!archived ? (
        <ModuleCard title="Edit license">
          <form
            className="grid gap-3 md:grid-cols-2"
            onChange={() => {
              if (duplicate) setDuplicate(false);
            }}
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy) return;
              setBusy(true);
              try {
              const formData = new FormData(event.currentTarget);
              if (duplicate) formData.set("confirmDuplicate", "true");
              const result = await updateCoachLicenseAction(formData);
              if (isFailure(result)) {
                setMessage(result.message);
                setDuplicate("code" in result && result.code === "duplicate");
                return;
              }
              setDuplicate(false);
              setMessage(result.message);
              router.refresh();
              } catch {
                setMessage("The license could not be saved.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <input type="hidden" name="licenseId" value={license.id} />
            <input type="hidden" name="coachId" value={license.coachId} />
            <label className="text-sm">License name<input name="name" defaultValue={license.name} required className={`${ui.input} mt-1`} /></label>
            <label className="text-sm">License type<input name="licenseType" defaultValue={license.licenseType} required className={`${ui.input} mt-1`} /></label>
            <label className="text-sm">Issuing organization<input name="issuer" defaultValue={license.issuer} required className={`${ui.input} mt-1`} /></label>
            <label className="text-sm">License number<input name="licenseNumber" defaultValue={license.licenseNumber || ""} className={`${ui.input} mt-1`} /></label>
            <label className="text-sm">Issue date<input name="issueDate" type="date" defaultValue={license.issueDate} required className={`${ui.input} mt-1`} /></label>
            <label className="text-sm">Expiration date<input name="expirationDate" type="date" defaultValue={license.expirationDate || ""} className={`${ui.input} mt-1`} /></label>
            <label className="text-sm md:col-span-2">Notes<textarea name="notes" defaultValue={license.notes || ""} className={`${ui.input} mt-1`} /></label>
            <button type="submit" disabled={busy} className={ui.btnPrimary}>
              {duplicate ? "Save anyway" : "Save"}
            </button>
          </form>
        </ModuleCard>
      ) : null}

      <ModuleCard title="Renew license">
        <form
          className="grid gap-3 md:grid-cols-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || renewing.current) return;
            renewing.current = true;
            setBusy(true);
            try {
              const result = await renewCoachLicenseAction(new FormData(event.currentTarget));
              if (isFailure(result)) {
                setMessage(result.message);
                return;
              }
              router.push(`/dashboard/coaches/licenses/${result.licenseId}`);
            } catch {
              setMessage("The license could not be renewed.");
            } finally {
              renewing.current = false;
              setBusy(false);
            }
          }}
        >
          <input type="hidden" name="licenseId" value={license.id} />
          <label className="text-sm">New issue date<input name="issueDate" type="date" required className={`${ui.input} mt-1`} /></label>
          <label className="text-sm">New expiration date<input name="expirationDate" type="date" className={`${ui.input} mt-1`} /></label>
          <label className="text-sm">License number<input name="licenseNumber" defaultValue={license.licenseNumber || ""} className={`${ui.input} mt-1`} /></label>
          <label className="text-sm">Renewal reason<input name="reason" required minLength={3} className={`${ui.input} mt-1`} /></label>
          <label className="text-sm md:col-span-2">Notes<textarea name="notes" className={`${ui.input} mt-1`} /></label>
          <button type="submit" disabled={busy} className={ui.btnPrimary}>Add Renewal</button>
        </form>
      </ModuleCard>

      {!archived ? (
        <ModuleCard title="Archive license">
          <form
            className="flex flex-col gap-3 sm:flex-row"
            onSubmit={async (event) => {
              event.preventDefault();
              const result = await archiveCoachLicenseAction(new FormData(event.currentTarget));
              setMessage(result.message);
              if (!isFailure(result)) router.refresh();
            }}
          >
            <input type="hidden" name="licenseId" value={license.id} />
            <input name="reason" required minLength={3} placeholder="Archive reason" className={ui.input} />
            <button type="submit" className={ui.btnSecondary}>Archive</button>
          </form>
        </ModuleCard>
      ) : null}

      <ModuleCard title="Documents">
        {!archived ? (
          <form
            className="mb-4 flex flex-col gap-2 sm:flex-row"
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy || attaching.current) return;
              const form = event.currentTarget;
              attaching.current = true;
              setBusy(true);
              try {
                const result = await attachCoachLicenseDocumentAction(new FormData(form));
                setMessage(result.message);
                if (!isFailure(result)) {
                  form.reset();
                  router.refresh();
                }
              } catch {
                setMessage("The document could not be attached.");
              } finally {
                attaching.current = false;
                setBusy(false);
              }
            }}
          >
            <input type="hidden" name="licenseId" value={license.id} />
            <input name="document" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" />
            <button type="submit" disabled={busy} className={ui.btnSecondary}>Attach document</button>
          </form>
        ) : null}
        {documents.length === 0 ? (
          <p className="text-sm text-content-muted">No documents attached.</p>
        ) : (
          <ul className="space-y-3">
            {documents.map((document) => (
              <li key={document.id} className="rounded-xl border border-panel px-3 py-3 text-sm">
                <p>
                  {document.originalFilename}
                  {document.archivedAt ? " · Archived" : ""}
                </p>
                <div className="mt-2 flex flex-wrap gap-3">
                  <button type="button" className={ui.link} onClick={() => openDocument(document.id, false)}>
                    View Document
                  </button>
                  <button type="button" className={ui.link} onClick={() => openDocument(document.id, true)}>
                    Download Document
                  </button>
                </div>
                {!document.archivedAt && !archived ? (
                  <form
                    className="mt-3 flex flex-col gap-2 sm:flex-row"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const result = await replaceCoachLicenseDocumentAction(new FormData(event.currentTarget));
                      setMessage(result.message);
                      if (result.ok) router.refresh();
                    }}
                  >
                    <input type="hidden" name="licenseId" value={license.id} />
                    <input type="hidden" name="documentId" value={document.id} />
                    <input name="document" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" />
                    <button type="submit" className={ui.btnSecondary}>Replace</button>
                  </form>
                ) : null}
                {!document.archivedAt ? (
                  <form
                    className="mt-2"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const result = await archiveCoachLicenseDocumentAction(new FormData(event.currentTarget));
                      setMessage(result.message);
                      if (result.ok) router.refresh();
                    }}
                  >
                    <input type="hidden" name="licenseId" value={license.id} />
                    <input type="hidden" name="documentId" value={document.id} />
                    <button type="submit" className={ui.link}>Archive document reference</button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </ModuleCard>

      <ModuleCard title="License history">
        {audit.length === 0 ? (
          <p className="text-sm text-content-muted">No history yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {audit.map((entry) => (
              <li key={entry.id}>
                {entry.createdAt} · {entry.action}
                {entry.reason ? ` · ${entry.reason}` : ""}
              </li>
            ))}
          </ul>
        )}
      </ModuleCard>

      {message ? <p className="text-sm text-content">{message}</p> : null}
    </div>
  );
}
