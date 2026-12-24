"use client";

import { useState, useTransition } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { updateParentContact } from "@/app/dashboard/parents/_lib/parent-management-actions";
import type { ParentCreateCandidate } from "@/app/dashboard/parents/_lib/parent-create-duplicates";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";
import { reliableParentPhoneKey } from "@/app/dashboard/parents/_lib/parent-input";

type ParentEditorProps = {
  parentId: number;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  canWrite: boolean;
};

export function ParentEditor({
  parentId,
  firstName,
  lastName,
  email,
  phone,
  canWrite,
}: ParentEditorProps) {
  const [form, setForm] = useState({
    firstName,
    lastName,
    email: email ?? "",
    phone: phone ?? "",
  });
  const [message, setMessage] = useState<string | null>(
    canWrite ? null : PARENT_MANAGEMENT_PREPARED_MESSAGE
  );
  const [candidates, setCandidates] = useState<ParentCreateCandidate[]>([]);
  const [duplicateKind, setDuplicateKind] = useState<string | null>(null);
  const [confirmedPhone, setConfirmedPhone] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const sharedPhoneConfirmed =
    confirmedPhone !== null &&
    reliableParentPhoneKey(confirmedPhone) === reliableParentPhoneKey(form.phone);

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canWrite || isPending) {
      return;
    }

    startTransition(() => {
      void updateParentContact({
        parentId,
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        phone: form.phone,
        sharedPhoneConfirmed,
        sharedPhoneConfirmedPhone: confirmedPhone,
      })
        .then((result) => {
          setMessage(result.message);
          setDuplicateKind(result.duplicateKind ?? null);
          setCandidates(result.candidates ?? []);
        })
        .catch(() => {
          setMessage("Could not save this parent. Refresh and try again.");
        });
    });
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {!canWrite ? (
        <p className="text-sm text-content-muted">{PARENT_MANAGEMENT_PREPARED_MESSAGE}</p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={ui.label} htmlFor="edit-parent-first">
            First name
          </label>
          <input
            id="edit-parent-first"
            className={ui.input}
            value={form.firstName}
            onChange={(event) =>
              setForm((current) => ({ ...current, firstName: event.target.value }))
            }
            disabled={!canWrite || isPending}
            required
          />
        </div>
        <div>
          <label className={ui.label} htmlFor="edit-parent-last">
            Last name
          </label>
          <input
            id="edit-parent-last"
            className={ui.input}
            value={form.lastName}
            onChange={(event) =>
              setForm((current) => ({ ...current, lastName: event.target.value }))
            }
            disabled={!canWrite || isPending}
            required
          />
        </div>
        <div>
          <label className={ui.label} htmlFor="edit-parent-email">
            Email (optional)
          </label>
          <input
            id="edit-parent-email"
            type="email"
            className={ui.input}
            value={form.email}
            onChange={(event) =>
              setForm((current) => ({ ...current, email: event.target.value }))
            }
            disabled={!canWrite || isPending}
          />
        </div>
        <div>
          <label className={ui.label} htmlFor="edit-parent-phone">
            Phone (optional)
          </label>
          <input
            id="edit-parent-phone"
            className={ui.input}
            value={form.phone}
            onChange={(event) => {
              setConfirmedPhone(null);
              setForm((current) => ({ ...current, phone: event.target.value }));
            }}
            disabled={!canWrite || isPending}
          />
        </div>
      </div>
      {candidates.length > 0 ? (
        <section className="space-y-3 rounded-2xl border border-panel p-4">
          <h3 className="text-base font-semibold text-heading">Existing parent profiles</h3>
          <ul className="space-y-2">
            {candidates.map((candidate) => (
              <li key={candidate.id} className="text-sm text-heading">
                {candidate.firstName} {candidate.lastName}
                {candidate.email ? ` · ${candidate.email}` : ""}
                {candidate.phone ? ` · ${candidate.phone}` : ""}
              </li>
            ))}
          </ul>
          {duplicateKind === "possible_duplicate" ? (
            <label className="flex items-start gap-2 text-sm text-content">
              <input
                type="checkbox"
                checked={sharedPhoneConfirmed}
                disabled={!canWrite || isPending}
                onChange={(event) =>
                  setConfirmedPhone(event.target.checked ? form.phone : null)
                }
              />
              <span>This is a shared family phone. Keep this parent profile.</span>
            </label>
          ) : null}
        </section>
      ) : null}
      <button type="submit" className={ui.btnPrimary} disabled={!canWrite || isPending}>
        Save changes
      </button>
      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
    </form>
  );
}
