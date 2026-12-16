"use client";

import { useState, useTransition } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { updateParentContact } from "@/app/dashboard/parents/_lib/parent-management-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";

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
  const [isPending, startTransition] = useTransition();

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
      })
        .then((result) => {
          setMessage(result.message);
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
            onChange={(event) =>
              setForm((current) => ({ ...current, phone: event.target.value }))
            }
            disabled={!canWrite || isPending}
          />
        </div>
      </div>
      <button type="submit" className={ui.btnPrimary} disabled={!canWrite || isPending}>
        Save changes
      </button>
      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
    </form>
  );
}
