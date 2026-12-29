/**
 * C4b monthly work-hours copy.
 * Dashboard currently renders English. Croatian copy follows the coaches catalog.
 */

import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export type CoachWorkHoursMonthlyMessages = {
  title: string;
  description: string;
  navLabel: string;
  reviewLink: string;
  month: string;
  year: string;
  coach: string;
  allCoaches: string;
  status: string;
  allStatuses: string;
  applyFilters: string;
  approvedHours: string;
  submittedHours: string;
  rejectedHours: string;
  recordedHours: string;
  coachesRepresented: string;
  approvedNotPayable: string;
  coachOverview: string;
  details: string;
  viewDetails: string;
  trainingSession: string;
  group: string;
  trainingDate: string;
  startTime: string;
  endTime: string;
  duration: string;
  review: string;
  openReview: string;
  empty: string;
  previousPage: string;
  nextPage: string;
  minutesCanonical: string;
  reportingNote: string;
};

const EN: CoachWorkHoursMonthlyMessages = {
  title: "Monthly Work Hours Overview",
  description:
    "Administrative monthly overview of recorded coach work hours. Approved, submitted, and rejected hours stay separate.",
  navLabel: "Work Hours",
  reviewLink: "Work Hours Review",
  month: "Month",
  year: "Year",
  coach: "Coach",
  allCoaches: "All coaches",
  status: "Status",
  allStatuses: "All statuses",
  applyFilters: "Apply filters",
  approvedHours: "Approved hours",
  submittedHours: "Submitted hours",
  rejectedHours: "Rejected hours",
  recordedHours: "Total recorded hours",
  coachesRepresented: "Coaches",
  approvedNotPayable:
    "Approved hours are not payable hours. This overview does not calculate compensation.",
  coachOverview: "Coach overview",
  details: "Detailed records",
  viewDetails: "View details",
  trainingSession: "Training session",
  group: "Group",
  trainingDate: "Training date",
  startTime: "Start",
  endTime: "End",
  duration: "Recorded duration",
  review: "Review",
  openReview: "Open review",
  empty: "No work-hour records match these filters.",
  previousPage: "Previous",
  nextPage: "Next",
  minutesCanonical: "Totals are calculated in minutes and shown as hours and minutes.",
  reportingNote:
    "The reporting month uses the training session date. A session that crosses midnight stays on its session date.",
};

const HR: CoachWorkHoursMonthlyMessages = {
  title: "Mjesečni pregled radnih sati",
  description:
    "Administrativni mjesečni pregled evidentiranih radnih sati trenera. Odobreni, predani i odbijeni sati ostaju odvojeni.",
  navLabel: "Radni sati",
  reviewLink: "Pregled radnih sati",
  month: "Mjesec",
  year: "Godina",
  coach: "Trener",
  allCoaches: "Svi treneri",
  status: "Status",
  allStatuses: "Svi statusi",
  applyFilters: "Primijeni filtre",
  approvedHours: "Odobreni sati",
  submittedHours: "Predani sati",
  rejectedHours: "Odbijeni sati",
  recordedHours: "Ukupno evidentirani sati",
  coachesRepresented: "Treneri",
  approvedNotPayable:
    "Odobreni sati nisu sati za isplatu. Ovaj pregled ne izračunava naknadu.",
  coachOverview: "Pregled po treneru",
  details: "Pojedinačni unosi",
  viewDetails: "Prikaži unose",
  trainingSession: "Trening termin",
  group: "Grupa",
  trainingDate: "Datum treninga",
  startTime: "Početak",
  endTime: "Završetak",
  duration: "Evidentirano trajanje",
  review: "Pregled",
  openReview: "Otvori pregled",
  empty: "Nema unosa radnih sati za odabrane filtre.",
  previousPage: "Prethodna",
  nextPage: "Sljedeća",
  minutesCanonical: "Zbrojevi se računaju u minutama i prikazuju kao sati i minute.",
  reportingNote:
    "Mjesec izvještaja koristi datum trening termina. Termin koji prelazi ponoć ostaje na datumu termina.",
};

export function coachWorkHoursMonthlyMessages(
  locale: "en" | "hr" = "en",
  terminology?: string | null
): CoachWorkHoursMonthlyMessages {
  const base = locale === "hr" ? HR : EN;
  const staff = resolveCoachTerminology(terminology, locale);
  if (staff.key === "coach") return base;
  return {
    ...base,
    title: staff.monthlyWorkHoursTitle,
    coach: staff.singular,
    allCoaches: staff.all,
    coachesRepresented: staff.countLabel,
    coachOverview: staff.overview,
    description:
      locale === "hr"
        ? `Administrativni mjesečni pregled evidentiranih radnih sati ${staff.genitivePlural}. Odobreni, predani i odbijeni sati ostaju odvojeni.`
        : `Administrative monthly overview of recorded ${staff.singularLower} work hours. Approved, submitted, and rejected hours stay separate.`,
  };
}
