"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
} from "@heroicons/react/24/outline";
import { z } from "zod";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import type {
  MemberFormState,
  MemberFormValues,
} from "@/app/dashboard/members/actions";
import type { MemberRecord } from "@/app/dashboard/members/_lib/types";
import { mapGender } from "@/app/dashboard/members/import/_lib/gender";
import { validateOib } from "@/app/dashboard/members/import/_lib/oib";

type MemberFormProps = {
  mode: "create" | "edit";
  initialData?: MemberRecord;
  onSubmit: (
    previousState: MemberFormState,
    formData: FormData
  ) => Promise<MemberFormState>;
};

const clientSchema = z.object({
  first_name: z.string().trim().min(1, "First name is required."),
  last_name: z.string().trim().min(1, "Last name is required."),
  email: z.string().trim().email("Enter a valid email address."),
  phone: z.string().trim().optional(),
  date_of_birth: z
    .string()
    .trim()
    .optional()
    .refine((value) => !value || !Number.isNaN(Date.parse(value)), {
      message: "Enter a valid birth date.",
    }),
  active: z.boolean(),
  club_role: z.enum(["member", "admin"]),
  external_code: z
    .string()
    .trim()
    .max(64, "External code must be under 64 characters.")
    .optional(),
  oib: z
    .string()
    .trim()
    .optional()
    .superRefine((value, ctx) => {
      if (!value) {
        return;
      }
      const result = validateOib(value);
      if (!result.formatValid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "OIB must be exactly 11 digits.",
        });
        return;
      }
      if (!result.checksumValid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "OIB checksum is invalid.",
        });
      }
    }),
  gender: z
    .string()
    .trim()
    .optional()
    .superRefine((value, ctx) => {
      if (!value) {
        return;
      }
      if (value === "Muški" || value === "Ženski") {
        return;
      }
      const mapped = mapGender(value);
      if (!mapped.recognized || !mapped.preview || mapped.preview === "Ostalo") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Choose Muški or Ženski, or leave empty.",
        });
      }
    }),
  address: z
    .string()
    .trim()
    .max(500, "Address must be under 500 characters.")
    .optional(),
});

function SubmitButton({ mode }: { mode: "create" | "edit" }) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className={`${ui.btnPrimary} disabled:cursor-not-allowed disabled:opacity-60`}
    >
      {pending
        ? mode === "create"
          ? "Creating..."
          : "Saving..."
        : mode === "create"
          ? "Create member"
          : "Save changes"}
    </button>
  );
}

function fieldValue(initialData: MemberRecord | undefined, key: keyof MemberFormValues) {
  if (key === "club_role") {
    return "member";
  }

  if (!initialData) {
    return key === "active" ? true : "";
  }

  if (key === "date_of_birth") {
    return initialData.date_of_birth ?? "";
  }

  if (key === "active") {
    return initialData.active;
  }

  if (key === "external_code") {
    return initialData.external_code ?? "";
  }

  if (key === "oib") {
    return initialData.oib ?? "";
  }

  if (key === "gender") {
    return initialData.gender ?? "";
  }

  if (key === "address") {
    return initialData.address ?? "";
  }

  return initialData[key] ?? "";
}

export function MemberForm({ mode, initialData, onSubmit }: MemberFormProps) {
  const initialValues = useMemo<MemberFormValues>(
    () => ({
      first_name: String(fieldValue(initialData, "first_name")),
      last_name: String(fieldValue(initialData, "last_name")),
      email: String(fieldValue(initialData, "email")),
      phone: String(fieldValue(initialData, "phone")),
      date_of_birth: String(fieldValue(initialData, "date_of_birth")),
      active: Boolean(fieldValue(initialData, "active")),
      club_role: fieldValue(initialData, "club_role") as "member" | "admin",
      external_code: String(fieldValue(initialData, "external_code")),
      oib: String(fieldValue(initialData, "oib")),
      gender: String(fieldValue(initialData, "gender")),
      address: String(fieldValue(initialData, "address")),
    }),
    [initialData]
  );
  const [values, setValues] = useState<MemberFormValues>(initialValues);
  const [clientErrors, setClientErrors] = useState<
    Partial<Record<keyof MemberFormValues, string>>
  >({});
  const [state, formAction] = useFormState(onSubmit, {
    ok: false,
    message: "",
  });

  function updateField<K extends keyof MemberFormValues>(
    key: K,
    value: MemberFormValues[K]
  ) {
    setValues((current) => ({ ...current, [key]: value }));
    setClientErrors((current) => ({ ...current, [key]: undefined }));
  }

  function validateBeforeSubmit(event: React.FormEvent<HTMLFormElement>) {
    const parsed = clientSchema.safeParse(values);

    if (parsed.success) {
      setClientErrors({});
      return;
    }

    event.preventDefault();
    const flattened = parsed.error.flatten().fieldErrors;
    setClientErrors({
      first_name: flattened.first_name?.[0],
      last_name: flattened.last_name?.[0],
      email: flattened.email?.[0],
      phone: flattened.phone?.[0],
      date_of_birth: flattened.date_of_birth?.[0],
      active: flattened.active?.[0],
      club_role: flattened.club_role?.[0],
      external_code: flattened.external_code?.[0],
      oib: flattened.oib?.[0],
      gender: flattened.gender?.[0],
      address: flattened.address?.[0],
    });
  }

  const errors = { ...state.fieldErrors, ...clientErrors };

  return (
    <form action={formAction} onSubmit={validateBeforeSubmit} className="space-y-6">
      {state.message ? (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm ${
            state.ok
              ? "border-success/25 bg-success/10 text-success"
              : "border-danger/25 bg-danger/10 text-danger"
          }`}
        >
          {state.ok ? (
            <CheckCircleIcon className="h-5 w-5" />
          ) : (
            <ExclamationCircleIcon className="h-5 w-5" />
          )}
          {state.message}
        </div>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <label className="block">
          <span className="text-sm font-medium text-content-muted">First name</span>
          <input
            name="first_name"
            value={values.first_name}
            onChange={(event) => updateField("first_name", event.target.value)}
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
            required
          />
          {errors.first_name ? (
            <p className="mt-2 text-sm text-danger">{errors.first_name}</p>
          ) : null}
        </label>

        <label className="block">
          <span className="text-sm font-medium text-content-muted">Last name</span>
          <input
            name="last_name"
            value={values.last_name}
            onChange={(event) => updateField("last_name", event.target.value)}
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
            required
          />
          {errors.last_name ? (
            <p className="mt-2 text-sm text-danger">{errors.last_name}</p>
          ) : null}
        </label>

        <label className="block">
          <span className="text-sm font-medium text-content-muted">Email</span>
          <input
            name="email"
            type="email"
            value={values.email}
            onChange={(event) => updateField("email", event.target.value)}
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
            required
          />
          {errors.email ? (
            <p className="mt-2 text-sm text-danger">{errors.email}</p>
          ) : null}
        </label>

        <label className="block">
          <span className="text-sm font-medium text-content-muted">Phone</span>
          <input
            name="phone"
            value={values.phone}
            onChange={(event) => updateField("phone", event.target.value)}
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
          />
          {errors.phone ? (
            <p className="mt-2 text-sm text-danger">{errors.phone}</p>
          ) : null}
        </label>

        <label className="block">
          <span className="text-sm font-medium text-content-muted">
            Date of birth
          </span>
          <input
            name="date_of_birth"
            type="date"
            value={values.date_of_birth}
            onChange={(event) =>
              updateField("date_of_birth", event.target.value)
            }
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
          />
          {errors.date_of_birth ? (
            <p className="mt-2 text-sm text-danger">
              {errors.date_of_birth}
            </p>
          ) : null}
        </label>

        <label className="flex items-center justify-between gap-4 module-inset rounded-2xl border border-panel bg-panel-inset px-4 py-3">
          <span>
            <span className="block text-sm font-medium text-content-muted">
              Active
            </span>
            <span className="text-sm text-content-faint">
              Inactive members stay visible but are filtered separately.
            </span>
          </span>
          <select
            name="active"
            value={String(values.active)}
            onChange={(event) => updateField("active", event.target.value === "true")}
            className="rounded-full border border-panel bg-panel-inset px-4 py-2 text-sm text-heading focus:border-accent/60 focus:outline-none"
          >
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </label>

        <label className="block">
          <span className="text-sm font-medium text-content-muted">
            External code
          </span>
          <input
            name="external_code"
            value={values.external_code}
            onChange={(event) =>
              updateField("external_code", event.target.value)
            }
            maxLength={64}
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
          />
          {errors.external_code ? (
            <p className="mt-2 text-sm text-danger">{errors.external_code}</p>
          ) : null}
        </label>

        <label className="block">
          <span className="text-sm font-medium text-content-muted">OIB</span>
          <input
            name="oib"
            value={values.oib}
            onChange={(event) => updateField("oib", event.target.value)}
            inputMode="numeric"
            autoComplete="off"
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
          />
          {errors.oib ? (
            <p className="mt-2 text-sm text-danger">{errors.oib}</p>
          ) : null}
        </label>

        <label className="block">
          <span className="text-sm font-medium text-content-muted">Gender</span>
          <select
            name="gender"
            value={values.gender}
            onChange={(event) => updateField("gender", event.target.value)}
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading focus:border-accent/60 focus:outline-none"
          >
            <option value="">—</option>
            <option value="Muški">Muški</option>
            <option value="Ženski">Ženski</option>
          </select>
          {errors.gender ? (
            <p className="mt-2 text-sm text-danger">{errors.gender}</p>
          ) : null}
        </label>

        <label className="block md:col-span-2">
          <span className="text-sm font-medium text-content-muted">Address</span>
          <input
            name="address"
            value={values.address}
            onChange={(event) => updateField("address", event.target.value)}
            maxLength={500}
            className="ui-input mt-2 w-full rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none"
          />
          {errors.address ? (
            <p className="mt-2 text-sm text-danger">{errors.address}</p>
          ) : null}
        </label>

        {mode === "create" ? (
          <label className="flex items-center justify-between gap-4 module-inset rounded-2xl border border-panel bg-panel-inset px-4 py-3 md:col-span-2">
            <input type="hidden" name="club_role" value={values.club_role} />
            <span>
              <span className="block text-sm font-medium text-content-muted">
                Grant admin rights
              </span>
              <span className="text-sm text-content-faint">
                Updates the matching user profile for this club to admin.
              </span>
            </span>
            <input
              type="checkbox"
              checked={values.club_role === "admin"}
              onChange={(event) =>
                updateField("club_role", event.target.checked ? "admin" : "member")
              }
              className="h-5 w-5 rounded border-panel bg-panel-inset text-accent focus:ring-accent"
            />
            {errors.club_role ? (
              <p className="mt-2 text-sm text-danger">{errors.club_role}</p>
            ) : null}
          </label>
        ) : (
          <input type="hidden" name="club_role" value="member" />
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SubmitButton mode={mode} />
        <Link
          href="/dashboard/members"
          className={`${ui.btnSecondary} text-center`}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
