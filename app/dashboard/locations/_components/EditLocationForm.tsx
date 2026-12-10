"use client";

import { useState, useTransition } from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  deactivateLocationAction,
  reactivateLocationAction,
  updateLocationAction,
} from "@/app/dashboard/locations/_lib/actions";
import type {
  LocationActionResult,
  LocationDetail,
} from "@/app/dashboard/locations/_lib/types";

type EditLocationFormProps = {
  location: LocationDetail;
};

function toFormState(location: LocationDetail) {
  return {
    name: location.name,
    address: location.address ?? "",
    city: location.city ?? "",
    description: location.description ?? "",
    recommended_max_athletes:
      location.recommended_max_athletes == null
        ? ""
        : String(location.recommended_max_athletes),
  };
}

export function EditLocationForm({ location }: EditLocationFormProps) {
  const [form, setForm] = useState(() => toFormState(location));
  const [active, setActive] = useState(location.active);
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
      const result = await updateLocationAction(
        location.id,
        { ok: false, message: "" },
        formData
      );
      setFeedback(result);
    });
  }

  function handleDeactivate() {
    if (isPending) {
      return;
    }

    startTransition(async () => {
      const result = await deactivateLocationAction(location.id);
      setFeedback(result);
      if (result.ok) {
        setActive(false);
      }
    });
  }

  function handleReactivate() {
    if (isPending) {
      return;
    }

    startTransition(async () => {
      const result = await reactivateLocationAction(location.id);
      setFeedback(result);
      if (result.ok) {
        setActive(true);
      }
    });
  }

  return (
    <div className="space-y-8">
      <form onSubmit={handleSubmit} className="space-y-5">
        {feedback ? (
          <p
            className={`flex items-start gap-2 text-sm ${
              feedback.ok ? "text-success" : "text-danger"
            }`}
            role="status"
          >
            {feedback.ok ? (
              <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <ExclamationCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </p>
        ) : null}

        <div>
          <label className={ui.label} htmlFor="edit-location-name">
            Name
          </label>
          <input
            id="edit-location-name"
            name="name"
            className={ui.input}
            value={form.name}
            onChange={handleChange}
            required
            disabled={isPending}
          />
        </div>

        <div>
          <label className={ui.label} htmlFor="edit-location-address">
            Address
          </label>
          <input
            id="edit-location-address"
            name="address"
            className={ui.input}
            value={form.address}
            onChange={handleChange}
            disabled={isPending}
          />
        </div>

        <div>
          <label className={ui.label} htmlFor="edit-location-city">
            City
          </label>
          <input
            id="edit-location-city"
            name="city"
            className={ui.input}
            value={form.city}
            onChange={handleChange}
            disabled={isPending}
          />
        </div>

        <div>
          <label className={ui.label} htmlFor="edit-location-description">
            Description
          </label>
          <textarea
            id="edit-location-description"
            name="description"
            className={ui.input}
            rows={3}
            value={form.description}
            onChange={handleChange}
            disabled={isPending}
          />
        </div>

        <div>
          <label className={ui.label} htmlFor="edit-location-recommended-max">
            Recommended max athletes
          </label>
          <input
            id="edit-location-recommended-max"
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
            Advisory only. Empty means no limit set. Never blocks Schedule
            creation.
          </p>
        </div>

        <button type="submit" className={ui.btnPrimary} disabled={isPending}>
          {isPending ? "Saving…" : "Save changes"}
        </button>
      </form>

      <div className="space-y-3 rounded-2xl border border-panel bg-panel-inset p-4">
        <div>
          <p className="text-sm font-medium text-heading">Status</p>
          <p className="mt-1 text-sm text-content-muted">
            {active
              ? "This location is active and available for future Schedules."
              : "This location is inactive. Historical references stay intact."}
          </p>
        </div>

        {active ? (
          <button
            type="button"
            className={ui.btnSecondary}
            disabled={isPending}
            onClick={handleDeactivate}
          >
            Deactivate location
          </button>
        ) : (
          <button
            type="button"
            className={ui.btnPrimary}
            disabled={isPending}
            onClick={handleReactivate}
          >
            Reactivate location
          </button>
        )}
      </div>
    </div>
  );
}
