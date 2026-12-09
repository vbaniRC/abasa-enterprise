"use client";

import { useState, useTransition } from "react";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import {
  deleteGroupAction,
  updateGroupAction,
} from "@/app/dashboard/groups/_lib/actions";
import type {
  GroupActionResult,
  GroupDetail,
  ProgramOption,
} from "@/app/dashboard/groups/_lib/types";

type EditGroupFormProps = {
  group: GroupDetail;
  programs: ProgramOption[];
};

function toFormState(group: GroupDetail) {
  return {
    program_id: group.program_id,
    name: group.name,
    level: group.level ?? "",
    age_group: group.age_group ?? "",
    description: group.description ?? "",
    min_age: group.min_age == null ? "" : String(group.min_age),
    max_age: group.max_age == null ? "" : String(group.max_age),
  };
}

export function EditGroupForm({ group, programs }: EditGroupFormProps) {
  const [form, setForm] = useState(() => toFormState(group));
  const [feedback, setFeedback] = useState<GroupActionResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const canSubmit = programs.length > 0 && !isPending;

  function handleChange(
    event: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >
  ) {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
    setFeedback(null);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSubmit) {
      return;
    }

    if (!programs.some((program) => program.id === form.program_id)) {
      setFeedback({
        ok: false,
        message: "Select a program from the list for this club.",
      });
      return;
    }

    const formData = new FormData();
    formData.set("program_id", form.program_id);
    formData.set("name", form.name);
    formData.set("level", form.level);
    formData.set("age_group", form.age_group);
    formData.set("description", form.description);
    formData.set("min_age", form.min_age);
    formData.set("max_age", form.max_age);

    startTransition(async () => {
      const result = await updateGroupAction(
        group.id,
        { ok: false, message: "" },
        formData
      );
      setFeedback(result);
    });
  }

  function handleDelete() {
    if (isPending) {
      return;
    }

    startTransition(async () => {
      const result = await deleteGroupAction(group.id, {
        ok: false,
        message: "",
      });
      setFeedback(result);
    });
  }

  if (programs.length === 0) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-content-muted">
          Program options could not be shown for this club, so this group cannot
          be edited safely.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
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
          <label className={ui.label} htmlFor="program_id">
            Program
          </label>
          <select
            id="program_id"
            name="program_id"
            className={ui.input}
            value={form.program_id}
            onChange={handleChange}
            required
            disabled={isPending}
          >
            {programs.map((program) => (
              <option key={program.id} value={program.id}>
                {program.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={ui.label} htmlFor="name">
            Group Name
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
          <label className={ui.label} htmlFor="level">
            Level
          </label>
          <input
            id="level"
            name="level"
            className={ui.input}
            value={form.level}
            onChange={handleChange}
            disabled={isPending}
          />
        </div>

        <div>
          <label className={ui.label} htmlFor="age_group">
            Age Group
          </label>
          <input
            id="age_group"
            name="age_group"
            className={ui.input}
            value={form.age_group}
            onChange={handleChange}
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

        <div className="flex gap-4">
          <div className="flex-1">
            <label className={ui.label} htmlFor="min_age">
              Min Age
            </label>
            <input
              id="min_age"
              name="min_age"
              type="number"
              className={ui.input}
              value={form.min_age}
              onChange={handleChange}
              disabled={isPending}
            />
          </div>

          <div className="flex-1">
            <label className={ui.label} htmlFor="max_age">
              Max Age
            </label>
            <input
              id="max_age"
              name="max_age"
              type="number"
              className={ui.input}
              value={form.max_age}
              onChange={handleChange}
              disabled={isPending}
            />
          </div>
        </div>

        <button
          type="submit"
          className={`${ui.btnPrimary} disabled:cursor-not-allowed disabled:opacity-60`}
          disabled={!canSubmit}
        >
          {isPending ? "Saving..." : "Save Changes"}
        </button>
      </form>

      <button
        type="button"
        onClick={handleDelete}
        className={`${ui.btnDanger} disabled:cursor-not-allowed disabled:opacity-60`}
        disabled={isPending}
      >
        {isPending ? "Working..." : "Delete Group"}
      </button>
    </div>
  );
}
