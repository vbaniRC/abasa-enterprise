/**
 * Coach work-hours UI copy.
 * Dashboard currently renders English. Croatian copy is catalogued for the
 * existing en/hr localization pattern used by coaches export.
 */

import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export const COACH_WORK_HOURS_LOCALES = ["en", "hr"] as const;
export type CoachWorkHoursLocale = (typeof COACH_WORK_HOURS_LOCALES)[number];
export const COACH_WORK_HOURS_DEFAULT_LOCALE: CoachWorkHoursLocale = "en";

export type CoachWorkHoursMessages = {
  workHours: string;
  recordWork: string;
  recentEntries: string;
  date: string;
  workType: string;
  duration: string;
  status: string;
  training: string;
  other: string;
  draft: string;
  submitted: string;
  approved: string;
  rejected: string;
  saveDraft: string;
  submitForApproval: string;
  trainingSession: string;
  actualStart: string;
  actualEnd: string;
  description: string;
  approve: string;
  reject: string;
  rejectionReason: string;
  confirmApprove: string;
  reviewTitle: string;
  reviewDescription: string;
  myWorkHours: string;
  myWorkHoursDescription: string;
  emptyRecent: string;
  emptyReview: string;
  schemaUnavailable: string;
  coach: string;
  sessionOrDescription: string;
  cancel: string;
  correctionReason: string;
  correctApproved: string;
  selfApprovalBlocked: string;
  selectSession: string;
  edit: string;
  measuredTime: string;
  approvedTime: string;
  auditHistory: string;
};

const EN: CoachWorkHoursMessages = {
  workHours: "Work Hours",
  recordWork: "Record Work",
  recentEntries: "Recent work entries",
  date: "Date",
  workType: "Work type",
  duration: "Actual duration",
  status: "Approval status",
  training: "Training",
  other: "Other",
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  saveDraft: "Save Draft",
  submitForApproval: "Submit for Approval",
  trainingSession: "Training Session",
  actualStart: "Actual start",
  actualEnd: "Actual end",
  description: "Description",
  approve: "Approve",
  reject: "Reject",
  rejectionReason: "Rejection reason",
  confirmApprove: "Approve this work record?",
  reviewTitle: "Work Hours Review",
  reviewDescription:
    "Review automatically recorded coach work from Attendance. Measured times stay in the audit history when a manager corrects them.",
  myWorkHours: "My Work Hours",
  myWorkHoursDescription:
    "Record actual work time. Scheduled sessions are not converted into worked hours automatically.",
  emptyRecent: "No work entries yet.",
  emptyReview: "No work records to review.",
  schemaUnavailable:
    "Work hours are not available until the C4a database migration is applied.",
  coach: "Coach",
  sessionOrDescription: "Session or description",
  cancel: "Cancel",
  correctionReason: "Correction reason",
  correctApproved: "Correct work times",
  selfApprovalBlocked: "You cannot approve work that you submitted.",
  selectSession: "Select a session",
  edit: "Edit",
  measuredTime: "Automatically measured time",
  approvedTime: "Manager-approved time",
  auditHistory: "Audit history",
};

const HR: CoachWorkHoursMessages = {
  workHours: "Radni sati",
  recordWork: "Evidentiraj rad",
  recentEntries: "Nedavni unosi rada",
  date: "Datum",
  workType: "Vrsta rada",
  duration: "Stvarno trajanje",
  status: "Status odobrenja",
  training: "Trening",
  other: "Ostalo",
  draft: "Skica",
  submitted: "Predano",
  approved: "Odobreno",
  rejected: "Odbijeno",
  saveDraft: "Spremi skicu",
  submitForApproval: "Predaj na odobrenje",
  trainingSession: "Trening termin",
  actualStart: "Stvarni početak",
  actualEnd: "Stvarni završetak",
  description: "Opis",
  approve: "Odobri",
  reject: "Odbij",
  rejectionReason: "Razlog odbijanja",
  confirmApprove: "Odobriti ovaj unos rada?",
  reviewTitle: "Pregled radnih sati",
  reviewDescription:
    "Pregledajte automatski evidentirani rad trenera iz evidencije dolazaka. Izmjerena vremena ostaju u povijesti kada ih voditelj ispravi.",
  myWorkHours: "Moji radni sati",
  myWorkHoursDescription:
    "Evidentirajte stvarno radno vrijeme. Zakazani termini se ne pretvaraju automatski u odrađene sate.",
  emptyRecent: "Još nema unosa rada.",
  emptyReview: "Nema unosa rada za pregled.",
  schemaUnavailable:
    "Radni sati nisu dostupni dok se ne primijeni C4a migracija baze.",
  coach: "Trener",
  sessionOrDescription: "Termin ili opis",
  cancel: "Odustani",
  correctionReason: "Razlog ispravka",
  correctApproved: "Ispravi radno vrijeme",
  selfApprovalBlocked: "Ne možete odobriti rad koji ste sami predali.",
  selectSession: "Odaberite termin",
  edit: "Uredi",
  measuredTime: "Automatski izmjereno vrijeme",
  approvedTime: "Vrijeme koje je odobrio voditelj",
  auditHistory: "Povijest izmjena",
};

export function coachWorkHoursMessages(
  locale: CoachWorkHoursLocale = COACH_WORK_HOURS_DEFAULT_LOCALE,
  terminology?: string | null
): CoachWorkHoursMessages {
  const base = locale === "hr" ? HR : EN;
  const staff = resolveCoachTerminology(terminology, locale);
  if (staff.key === "coach") return base;
  return {
    ...base,
    coach: staff.singular,
    reviewTitle: staff.reviewTitle,
    reviewDescription:
      locale === "hr"
        ? `Pregledajte automatski evidentirani rad ${staff.genitivePlural} iz evidencije dolazaka. Izmjerena vremena ostaju u povijesti kada ih voditelj ispravi.`
        : `Review automatically recorded ${staff.singularLower} work from Attendance. Measured times stay in the audit history when a manager corrects them.`,
  };
}
