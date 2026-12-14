"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  InformationCircleIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";

export type ClubInformationData = {
  name: string;
  club_type: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  oib: string | null;
  iban: string | null;
  banka: string | null;
  mbs: string | null;
  category: string | null;
  membership_type: string | null;
  rental_type: string | null;
  email: string | null;
  phone: string | null;
  logo_url: string | null;
  created_at: string | null;
};

type ClubInformationModalProps = {
  club: ClubInformationData;
};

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

const FIELD_ROWS: Array<{
  label: string;
  getValue: (club: ClubInformationData) => string;
}> = [
  { label: "Name", getValue: (club) => displayValue(club.name) },
  { label: "Club type", getValue: (club) => displayValue(club.club_type) },
  { label: "Category", getValue: (club) => displayValue(club.category) },
  {
    label: "Membership type",
    getValue: (club) => displayValue(club.membership_type),
  },
  { label: "Rental type", getValue: (club) => displayValue(club.rental_type) },
  { label: "Address", getValue: (club) => displayValue(club.address) },
  { label: "City", getValue: (club) => displayValue(club.city) },
  { label: "Country", getValue: (club) => displayValue(club.country) },
  { label: "Phone", getValue: (club) => displayValue(club.phone) },
  { label: "Email", getValue: (club) => displayValue(club.email) },
  { label: "OIB", getValue: (club) => displayValue(club.oib) },
  { label: "MBS", getValue: (club) => displayValue(club.mbs) },
  { label: "Bank", getValue: (club) => displayValue(club.banka) },
  { label: "IBAN", getValue: (club) => displayValue(club.iban) },
  { label: "Logo URL", getValue: (club) => displayValue(club.logo_url) },
  {
    label: "Created",
    getValue: (club) => formatCreatedAt(club.created_at),
  },
];

export function ClubInformationModal({ club }: ClubInformationModalProps) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    previouslyFocused.current = document.activeElement as HTMLElement | null;
    const triggerElement = triggerRef.current;
    closeRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);

      const focusTarget = previouslyFocused.current ?? triggerElement;
      window.requestAnimationFrame(() => {
        focusTarget?.focus();
      });
    };
  }, [open]);

  function close() {
    setOpen(false);
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-panel text-content-muted transition hover:border-panel-strong hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        aria-label="View club information"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <InformationCircleIcon className="h-5 w-5" aria-hidden="true" />
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
          <button
            type="button"
            className="absolute inset-0 bg-black/60"
            aria-label="Close club information"
            onClick={close}
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="relative z-10 flex max-h-[min(90vh,44rem)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-panel bg-panel shadow-panel"
          >
            <div className="flex items-start justify-between gap-4 border-b border-panel px-6 py-5 sm:px-8">
              <h2
                id={titleId}
                className="text-2xl font-semibold text-heading"
              >
                Club Information
              </h2>
              <button
                ref={closeRef}
                type="button"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-panel text-content-muted transition hover:border-panel-strong hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                aria-label="Close"
                onClick={close}
              >
                <XMarkIcon className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5 sm:px-8 sm:py-6">
              <dl className="grid gap-3 sm:grid-cols-2">
                {FIELD_ROWS.map((field) => (
                  <div
                    key={field.label}
                    className="rounded-2xl border border-panel bg-panel-inset p-4"
                  >
                    <dt className="text-xs font-medium uppercase tracking-[0.2em] text-content-faint">
                      {field.label}
                    </dt>
                    <dd className="mt-2 break-words text-sm font-semibold text-heading">
                      {field.getValue(club)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
