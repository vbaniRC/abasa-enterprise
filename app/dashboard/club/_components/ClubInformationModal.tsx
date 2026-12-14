"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  InformationCircleIcon,
  PencilSquareIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";

import { updateClubInformationAction } from "@/app/dashboard/club/_lib/actions";
import type { ClubInformationData } from "@/app/dashboard/club/_lib/club-update";

export type { ClubInformationData };

type ClubInformationModalProps = {
  club: ClubInformationData;
};

type EditableFieldKey = Exclude<
  keyof ClubInformationData,
  "logo_url" | "created_at"
>;

type EditableField = {
  key: EditableFieldKey;
  label: string;
  type: "text" | "email" | "tel";
  required?: boolean;
};

const EDITABLE_FIELDS: EditableField[] = [
  { key: "name", label: "Club name", type: "text", required: true },
  { key: "club_type", label: "Club type", type: "text" },
  { key: "category", label: "Category", type: "text" },
  { key: "membership_type", label: "Membership type", type: "text" },
  { key: "rental_type", label: "Rental type", type: "text" },
  { key: "address", label: "Address", type: "text" },
  { key: "city", label: "City", type: "text" },
  { key: "country", label: "Country", type: "text" },
  { key: "phone", label: "Phone", type: "tel" },
  { key: "email", label: "Email", type: "email" },
  { key: "oib", label: "OIB", type: "text" },
  { key: "mbs", label: "MBS", type: "text" },
  { key: "banka", label: "Bank", type: "text" },
  { key: "iban", label: "IBAN", type: "text" },
];

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function displayValue(value?: string | null) {
  if (!value || value.trim().length === 0) {
    return "—";
  }

  return value;
}

function formatCreatedAt(value?: string | null) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 10);
  }

  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function emptyDraft(club: ClubInformationData): Record<EditableFieldKey, string> {
  return {
    name: club.name ?? "",
    club_type: club.club_type ?? "",
    category: club.category ?? "",
    membership_type: club.membership_type ?? "",
    rental_type: club.rental_type ?? "",
    address: club.address ?? "",
    city: club.city ?? "",
    country: club.country ?? "",
    phone: club.phone ?? "",
    email: club.email ?? "",
    oib: club.oib ?? "",
    mbs: club.mbs ?? "",
    banka: club.banka ?? "",
    iban: club.iban ?? "",
  };
}

function draftsEqual(
  a: Record<EditableFieldKey, string>,
  b: Record<EditableFieldKey, string>
) {
  return EDITABLE_FIELDS.every((field) => a[field.key] === b[field.key]);
}

function clubFingerprint(club: ClubInformationData) {
  return EDITABLE_FIELDS.map((field) => club[field.key] ?? "")
    .concat(club.logo_url ?? "", club.created_at ?? "")
    .join("\0");
}

function getFocusableElements(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  ).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true" &&
      element.tabIndex !== -1
  );
}

export function ClubInformationModal({ club }: ClubInformationModalProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [displayedClub, setDisplayedClub] = useState(club);
  const [draft, setDraft] = useState(() => emptyDraft(club));
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const latestClubRef = useRef(club);
  const localSaveGenerationRef = useRef(0);
  const appliedPropGenerationRef = useRef(0);

  const baselineDraft = useMemo(
    () => emptyDraft(displayedClub),
    [displayedClub]
  );
  const isDirty = editing && !draftsEqual(draft, baselineDraft);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);

  useEffect(() => {
    dirtyRef.current = isDirty;
    savingRef.current = saving;
  }, [isDirty, saving]);

  useEffect(() => {
    if (clubFingerprint(club) === clubFingerprint(latestClubRef.current)) {
      latestClubRef.current = club;
      appliedPropGenerationRef.current = localSaveGenerationRef.current;
      return;
    }

    if (localSaveGenerationRef.current > appliedPropGenerationRef.current) {
      return;
    }

    latestClubRef.current = club;
  }, [club]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const triggerElement = triggerRef.current;
    closeRef.current?.focus();

    function tryClose() {
      if (savingRef.current) {
        return;
      }

      if (dirtyRef.current) {
        const confirmed = window.confirm(
          "You have unsaved changes. Discard them and close?"
        );
        if (!confirmed) {
          return;
        }
      }

      setEditing(false);
      setFeedback(null);
      setOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        tryClose();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) {
        return;
      }

      const focusable = getFocusableElements(dialogRef.current);
      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (active === first || !dialogRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
        return;
      }

      if (active === last || !dialogRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);

      window.requestAnimationFrame(() => {
        triggerElement?.focus();
      });
    };
  }, [open]);

  function openModal() {
    const source = latestClubRef.current;
    setDisplayedClub(source);
    setDraft(emptyDraft(source));
    setEditing(false);
    setFeedback(null);
    setOpen(true);
  }

  function beginEdit() {
    setDraft(emptyDraft(displayedClub));
    setFeedback(null);
    setEditing(true);
  }

  function cancelEdit() {
    setDraft(emptyDraft(displayedClub));
    setFeedback(null);
    setEditing(false);
  }

  function requestClose() {
    if (savingRef.current) {
      return;
    }

    if (dirtyRef.current) {
      const confirmed = window.confirm(
        "You have unsaved changes. Discard them and close?"
      );
      if (!confirmed) {
        return;
      }
    }

    setEditing(false);
    setFeedback(null);
    setOpen(false);
  }

  async function save() {
    if (savingRef.current) {
      return;
    }

    setFeedback(null);
    setSaving(true);
    savingRef.current = true;

    try {
      const result = await updateClubInformationAction(draft);

      if (!result.ok) {
        setFeedback({ type: "error", message: result.message });
        return;
      }

      localSaveGenerationRef.current += 1;
      latestClubRef.current = result.club;
      setDisplayedClub(result.club);
      setDraft(emptyDraft(result.club));
      setEditing(false);
      setFeedback({ type: "success", message: result.message });
      router.refresh();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const dialog =
    open && typeof document !== "undefined"
      ? createPortal(
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 sm:p-6">
            <div
              className="absolute inset-0 bg-black/60"
              aria-hidden="true"
              onClick={requestClose}
            />

            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              tabIndex={-1}
              className="relative z-10 flex max-h-[min(90vh,44rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-border bg-surface-overlay shadow-xl outline-none"
            >
              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-surface-overlay px-6 py-5 sm:px-8">
                <h2
                  id={titleId}
                  className="text-2xl font-semibold text-heading"
                >
                  Club Information
                </h2>
                <div className="flex shrink-0 items-center gap-2">
                  {!editing ? (
                    <button
                      ref={editRef}
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded-full border border-panel px-3 py-2 text-sm font-semibold text-content-muted transition hover:border-panel-strong hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                      onClick={beginEdit}
                    >
                      <PencilSquareIcon className="h-4 w-4" aria-hidden="true" />
                      Edit
                    </button>
                  ) : null}
                  <button
                    ref={closeRef}
                    type="button"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-panel text-content-muted transition hover:border-panel-strong hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                    aria-label="Close"
                    onClick={requestClose}
                    disabled={saving}
                  >
                    <XMarkIcon className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto bg-surface-overlay px-6 py-5 sm:px-8 sm:py-6">
                {feedback ? (
                  <div
                    role="status"
                    className={`mb-4 rounded-2xl border px-4 py-3 text-sm ${
                      feedback.type === "success"
                        ? "border-success/25 bg-success/10 text-success"
                        : "border-warning/25 bg-warning/10 text-warning"
                    }`}
                  >
                    {feedback.message}
                  </div>
                ) : null}

                {editing ? (
                  <form
                    className="grid gap-4 sm:grid-cols-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      save();
                    }}
                  >
                    {EDITABLE_FIELDS.map((field) => (
                      <label key={field.key} className="block">
                        <span className="block text-sm font-medium text-content-muted">
                          {field.label}
                          {field.required ? " *" : ""}
                        </span>
                        <input
                          name={field.key}
                          type={field.type}
                          required={field.required}
                          disabled={saving}
                          value={draft[field.key]}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                          }
                          className="mt-2 w-full rounded-2xl border border-border bg-surface-raised px-4 py-3 text-sm text-heading placeholder:text-content-faint focus:border-accent/60 focus:outline-none disabled:opacity-60"
                        />
                      </label>
                    ))}

                    <div className="rounded-2xl border border-dashed border-border bg-surface-raised p-4 sm:col-span-2">
                      <p className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
                        Read-only
                      </p>
                      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div>
                          <dt className="text-sm text-content-muted">Logo URL</dt>
                          <dd className="mt-1 break-words text-sm font-semibold text-heading">
                            {displayValue(displayedClub.logo_url)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-sm text-content-muted">Created</dt>
                          <dd className="mt-1 text-sm font-semibold text-heading">
                            {formatCreatedAt(displayedClub.created_at)}
                          </dd>
                        </div>
                      </dl>
                      <p className="mt-3 text-xs text-content-subtle">
                        Logo changes use Club Logo. Created date cannot be
                        edited.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center justify-center rounded-full bg-accent px-5 py-3 text-sm font-semibold text-white transition hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {saving ? "Saving…" : "Save changes"}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={cancelEdit}
                        className="inline-flex items-center justify-center rounded-full border border-panel px-5 py-3 text-sm font-semibold text-content-muted transition hover:border-panel-strong hover:text-heading disabled:opacity-60"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <dl className="grid gap-3 sm:grid-cols-2">
                    {EDITABLE_FIELDS.map((field) => (
                      <div
                        key={field.key}
                        className="rounded-2xl border border-border bg-surface-raised p-4"
                      >
                        <dt className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
                          {field.label}
                        </dt>
                        <dd className="mt-2 break-words text-sm font-semibold text-heading">
                          {displayValue(displayedClub[field.key])}
                        </dd>
                      </div>
                    ))}
                    <div className="rounded-2xl border border-border bg-surface-raised p-4">
                      <dt className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
                        Logo URL
                      </dt>
                      <dd className="mt-2 break-words text-sm font-semibold text-heading">
                        {displayValue(displayedClub.logo_url)}
                      </dd>
                    </div>
                    <div className="rounded-2xl border border-border bg-surface-raised p-4">
                      <dt className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
                        Created
                      </dt>
                      <dd className="mt-2 break-words text-sm font-semibold text-heading">
                        {formatCreatedAt(displayedClub.created_at)}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-panel text-content-muted transition hover:border-panel-strong hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        aria-label="View club information"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openModal}
      >
        <InformationCircleIcon className="h-5 w-5" aria-hidden="true" />
      </button>

      {dialog}
    </>
  );
}
