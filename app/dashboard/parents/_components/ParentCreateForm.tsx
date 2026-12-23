"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { createParentContact } from "@/app/dashboard/parents/_lib/parent-management-actions";
import { PARENT_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/parents/_lib/parent-management-gate";

export function ParentCreateForm({ canWrite }: { canWrite: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(
    canWrite ? null : PARENT_MANAGEMENT_PREPARED_MESSAGE
  );
  const [isPending, startTransition] = useTransition();

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canWrite || isPending) {
      return;
    }

    const form = new FormData(event.currentTarget);

    startTransition(() => {
      void createParentContact({
        firstName: form.get("firstName"),
        lastName: form.get("lastName"),
        email: form.get("email"),
        phone: form.get("phone"),
      }).then((result) => {
        setMessage(result.message);

        if (result.ok && result.parentId) {
          router.push(`/dashboard/parents/${result.parentId}`);
        }
      });
    });
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={ui.label} htmlFor="new-parent-first">
            First name
          </label>
          <input id="new-parent-first" name="firstName" className={ui.input} required disabled={!canWrite || isPending} />
        </div>
        <div>
          <label className={ui.label} htmlFor="new-parent-last">
            Last name
          </label>
          <input id="new-parent-last" name="lastName" className={ui.input} required disabled={!canWrite || isPending} />
        </div>
        <div>
          <label className={ui.label} htmlFor="new-parent-email">
            Email (optional)
          </label>
          <input id="new-parent-email" name="email" type="email" className={ui.input} disabled={!canWrite || isPending} />
        </div>
        <div>
          <label className={ui.label} htmlFor="new-parent-phone">
            Phone (optional)
          </label>
          <input id="new-parent-phone" name="phone" className={ui.input} disabled={!canWrite || isPending} />
        </div>
      </div>
      <button type="submit" className={ui.btnPrimary} disabled={!canWrite || isPending}>
        Save parent
      </button>
      {message ? <p className="text-sm text-content-muted">{message}</p> : null}
    </form>
  );
}
