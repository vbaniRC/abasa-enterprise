import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export type CoachAvailabilityMessages = {
  title: string;
  description: string;
  navLabel: string;
  coach: string;
  date: string;
  week: string;
  status: string;
  all: string;
  available: string;
  unavailable: string;
  notConfigured: string;
  conflict: string;
  timezone: string;
  weekly: string;
  unavailability: string;
  sessions: string;
  substitutions: string;
  conflicts: string;
  empty: string;
  emptySessions: string;
  emptyConflicts: string;
  editWeekly: string;
  addUnavailability: string;
  cancelUnavailability: string;
  cancelled: string;
  history: string;
  save: string;
  note: string;
  category: string;
  vacation: string;
  sickLeave: string;
  personal: string;
  other: string;
  fullDay: string;
  start: string;
  end: string;
  effectiveStart: string;
  effectiveEnd: string;
  unavailableDay: string;
  previous: string;
  next: string;
};

const EN: CoachAvailabilityMessages = {
  title: "Coach Availability",
  description:
    "Weekly availability and temporary unavailability. Warnings do not change training sessions.",
  navLabel: "Availability",
  coach: "Coach",
  date: "Date",
  week: "Week",
  status: "Availability status",
  all: "All",
  available: "Available",
  unavailable: "Unavailable",
  notConfigured: "Not configured",
  conflict: "Conflict",
  timezone: "Club timezone",
  weekly: "Weekly availability",
  unavailability: "Temporary unavailability",
  sessions: "Scheduled training sessions",
  substitutions: "Active substitutions",
  conflicts: "Conflict warnings",
  empty: "No coaches match these filters.",
  emptySessions: "No scheduled training sessions.",
  emptyConflicts: "No conflict warnings.",
  editWeekly: "Edit Weekly Availability",
  addUnavailability: "Add Unavailability",
  cancelUnavailability: "Cancel Unavailability",
  cancelled: "Cancelled",
  history: "History",
  save: "Save",
  note: "Administrative note",
  category: "Category",
  vacation: "Vacation",
  sickLeave: "Sick leave",
  personal: "Personal",
  other: "Other",
  fullDay: "Full day",
  start: "Start",
  end: "End",
  effectiveStart: "Effective start",
  effectiveEnd: "Effective end",
  unavailableDay: "Unavailable",
  previous: "Previous",
  next: "Next",
};

const HR: CoachAvailabilityMessages = {
  ...EN,
  title: "Dostupnost trenera",
  description:
    "Tjedna dostupnost i privremena nedostupnost. Upozorenja ne mijenjaju treninge.",
  navLabel: "Dostupnost",
  coach: "Trener",
  date: "Datum",
  week: "Tjedan",
  status: "Status dostupnosti",
  all: "Sve",
  available: "Dostupan",
  unavailable: "Nedostupan",
  notConfigured: "Nije konfigurirano",
  conflict: "Sukob",
  timezone: "Vremenska zona kluba",
  weekly: "Tjedna dostupnost",
  unavailability: "Privremena nedostupnost",
  sessions: "Zakazani treninzi",
  substitutions: "Aktivne zamjene",
  conflicts: "Upozorenja o sukobu",
  empty: "Nema trenera za ove filtre.",
  emptySessions: "Nema zakazanih treninga.",
  emptyConflicts: "Nema upozorenja o sukobu.",
  editWeekly: "Uredi tjednu dostupnost",
  addUnavailability: "Dodaj nedostupnost",
  cancelUnavailability: "Otkaži nedostupnost",
  cancelled: "Otkazano",
  history: "Povijest",
  save: "Spremi",
  note: "Administrativna bilješka",
  category: "Kategorija",
  vacation: "Godišnji odmor",
  sickLeave: "Bolovanje",
  personal: "Osobno",
  other: "Ostalo",
  fullDay: "Cijeli dan",
  start: "Početak",
  end: "Kraj",
  effectiveStart: "Vrijedi od",
  effectiveEnd: "Vrijedi do",
  unavailableDay: "Nedostupan",
  previous: "Prethodna",
  next: "Sljedeća",
};

export function coachAvailabilityMessages(
  locale: "en" | "hr" = "en",
  terminology?: string | null
) {
  const base = locale === "hr" ? HR : EN;
  const staff = resolveCoachTerminology(terminology, locale);
  if (staff.key === "coach") return base;
  return {
    ...base,
    title: staff.availabilityTitle,
    coach: staff.singular,
    empty:
      locale === "hr"
        ? `Nema ${staff.genitivePlural} za ove filtre.`
        : `No ${staff.pluralLower} match these filters.`,
  };
}
