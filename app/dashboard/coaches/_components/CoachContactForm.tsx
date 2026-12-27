"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  createCoachContact,
  updateCoachContact,
} from "@/app/dashboard/coaches/_lib/coach-management-actions";
import { COACH_MANAGEMENT_PREPARED_MESSAGE } from "@/app/dashboard/coaches/_lib/coach-management-gate";
import type { CoachDirectoryRow } from "@/app/dashboard/coaches/_lib/coach-input";

type Props = {
  mode: "create" | "edit";
  canWrite: boolean;
  coach?: CoachDirectoryRow;
};

export function CoachContactForm({ mode, canWrite, coach }: Props) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(
    canWrite ? null : COACH_MANAGEMENT_PREPARED_MESSAGE
  );
  const [tone, setTone] = useState<"warning" | "danger" | "success">(
    canWrite ? "danger" : "warning"
  );
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canWrite) {
      setTone("warning");
      setMessage(COACH_MANAGEMENT_PREPARED_MESSAGE);
      return;
    }

    const form = new FormData(event.currentTarget);
    setPending(true);

    try {
      const result =
        mode === "create"
          ? await createCoachContact({
              firstName: form.get("firstName"),
              lastName: form.get("lastName"),
              email: form.get("email"),
              phone: form.get("phone"),
              active: form.get("active"),
            })
          : await updateCoachContact({
              coachId: coach?.id,
              firstName: form.get("firstName"),
              lastName: form.get("lastName"),
              email: form.get("email"),
              phone: form.get("phone"),
              active: form.get("active"),
            });

      setTone(result.ok ? "success" : "danger");
      setMessage(result.message);
      if (result.ok) {
        router.refresh();
        if (mode === "create" && result.coachId) {
          router.push(`/dashboard/coaches/${result.coachId}`);
        }
      }
    } catch {
      setTone("danger");
      setMessage("Could not save this coach.");
    } finally {
      setPending(false);
    }
  }

  const toneClass =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : "text-danger";

  return (
    <form onSubmit={onSubmit} className="grid min-w-0 gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={ui.label} htmlFor="coach-first-name">
            First name
          </label>
          <input
            id="coach-first-name"
            name="firstName"
            defaultValue={coach?.firstName ?? ""}
            disabled={!canWrite || pending}
            required
            className={ui.input}
            autoComplete="given-name"
          />
        </div>
        <div>
          <label className={ui.label} htmlFor="coach-last-name">
            Last name
          </label>
          <input
            id="coach-last-name"
            name="lastName"
            defaultValue={coach?.lastName ?? ""}
            disabled={!canWrite || pending}
            required
            className={ui.input}
            autoComplete="family-name"
          />
        </div>
      </div>
      <div>
        <label className={ui.label} htmlFor="coach-email">
          Email
        </label>
        <input
          id="coach-email"
          name="email"
          type="email"
          defaultValue={coach?.email ?? ""}
          disabled={!canWrite || pending}
          required
          className={ui.input}
          autoComplete="email"
        />
      </div>
      <div>
        <label className={ui.label} htmlFor="coach-phone">
          Phone
        </label>
        <input
          id="coach-phone"
          name="phone"
          defaultValue={coach?.phone ?? ""}
          disabled={!canWrite || pending}
          className={ui.input}
          autoComplete="tel"
        />
      </div>
      <div>
        <label className={ui.label} htmlFor="coach-active">
          Active status
        </label>
        <select
          id="coach-active"
          name="active"
          defaultValue={coach?.active === false ? "false" : "true"}
          disabled={!canWrite || pending}
          className={ui.input}
        >
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>
      {message ? <p className={`text-sm ${toneClass}`}>{message}</p> : null}
      {canWrite ? (
        <div>
          <button type="submit" className={ui.btnPrimary} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      ) : null}
    </form>
  );
}
