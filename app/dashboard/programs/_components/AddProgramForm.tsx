"use client";

import { useState, useTransition } from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { createProgramAction } from "@/app/dashboard/programs/_lib/actions";
import type { ProgramActionResult } from "@/app/dashboard/programs/_lib/types";

export function AddProgramForm() {
  const [form, setForm] = useState({
    name: "",
    description: "",
  });
  const [feedback, setFeedback] = useState<ProgramActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleChange(
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
    setFeedback(null);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    const formData = new FormData();
    formData.set("name", form.name);
    formData.set("description", form.description);

    startTransition(async () => {
      const result = await createProgramAction(
        { ok: false, message: "" },
        formData
      );
      setFeedback(result);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {feedback?.message ? (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm ${
            feedback.ok
              ? "border-success/25 bg-success/10 text-success"
              : "border-danger/25 bg-danger/10 text-danger"
          }`}
          role="status"
          aria-live="polite"
        >
          {feedback.ok ? (
            <CheckCircleIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
          ) : (
            <ExclamationCircleIcon
              className="h-5 w-5 shrink-0"
              aria-hidden="true"
            />
          )}
          {feedback.message}
        </div>
      ) : null}

      <div>
        <label className={ui.label} htmlFor="name">
          Program Name
        </label>
        <input
          id="name"
          name="name"
          className={ui.input}
          value={form.name}
          onChange={handleChange}
          required
          disabled={isPending}
        />
      </div>

      <div>
        <label className={ui.label} htmlFor="description">
          Description
        </label>
        <textarea
          id="description"
          name="description"
          className={ui.input}
          value={form.description}
          onChange={handleChange}
          disabled={isPending}
        />
      </div>

      <button
        type="submit"
        className={`${ui.btnPrimary} disabled:cursor-not-allowed disabled:opacity-60`}
        disabled={isPending}
      >
        {isPending ? "Saving..." : "Save Program"}
      </button>
    </form>
  );
}
