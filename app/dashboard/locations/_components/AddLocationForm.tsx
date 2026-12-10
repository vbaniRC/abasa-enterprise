"use client";

import { useState, useTransition } from "react";
import { ExclamationCircleIcon } from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import { createLocationAction } from "@/app/dashboard/locations/_lib/actions";
import type { LocationActionResult } from "@/app/dashboard/locations/_lib/types";

export function AddLocationForm() {
  const [form, setForm] = useState({
    name: "",
    address: "",
    city: "",
    description: "",
    recommended_max_athletes: "",
  });
  const [feedback, setFeedback] = useState<LocationActionResult | null>(null);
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
    formData.set("address", form.address);
    formData.set("city", form.city);
    formData.set("description", form.description);
    formData.set("recommended_max_athletes", form.recommended_max_athletes);

    startTransition(async () => {
      const result = await createLocationAction(
        { ok: false, message: "" },
        formData
      );
      setFeedback(result);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {feedback && !feedback.ok ? (
        <p className="flex items-start gap-2 text-sm text-danger" role="alert">
          <ExclamationCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{feedback.message}</span>
        </p>
      ) : null}

      <div>
        <label className={ui.label} htmlFor="location-name">
          Name
        </label>
        <input
          id="location-name"
          name="name"
          className={ui.input}
          value={form.name}
          onChange={handleChange}
          required
          disabled={isPending}
        />
      </div>

      <div>
        <label className={ui.label} htmlFor="location-address">
          Address
        </label>
        <input
          id="location-address"
          name="address"
          className={ui.input}
          value={form.address}
          onChange={handleChange}
          disabled={isPending}
        />
      </div>

      <div>
        <label className={ui.label} htmlFor="location-city">
          City
        </label>
        <input
          id="location-city"
          name="city"
          className={ui.input}
          value={form.city}
          onChange={handleChange}
          disabled={isPending}
        />
      </div>

      <div>
        <label className={ui.label} htmlFor="location-description">
          Description
        </label>
        <textarea
          id="location-description"
          name="description"
          className={ui.input}
          rows={3}
          value={form.description}
          onChange={handleChange}
          disabled={isPending}
        />
      </div>

      <div>
        <label className={ui.label} htmlFor="location-recommended-max">
          Recommended max athletes
        </label>
        <input
          id="location-recommended-max"
          name="recommended_max_athletes"
          className={ui.input}
          inputMode="numeric"
          pattern="[0-9]*"
          value={form.recommended_max_athletes}
          onChange={handleChange}
          disabled={isPending}
          placeholder="Optional"
        />
        <p className="mt-2 text-xs text-content-subtle">
          Advisory only. Leave empty for no limit. Future Schedules may warn when
          peak concurrent athletes exceed this value, but saving is never blocked.
        </p>
      </div>

      <button type="submit" className={ui.btnPrimary} disabled={isPending}>
        {isPending ? "Saving…" : "Create location"}
      </button>
    </form>
  );
}
