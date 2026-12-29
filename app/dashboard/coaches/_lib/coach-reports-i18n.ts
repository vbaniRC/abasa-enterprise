/**
 * C6 coaches and staff report copy.
 * Dashboard currently renders English. Croatian copy is catalogued for the
 * same language switch used by the other coaches exports.
 */

import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export type CoachReportLocale = "en" | "hr";

export type CoachReportMessages = {
  locale: CoachReportLocale;
  title: string;
  description: string;
  navLabel: string;
  reportType: string;
  individualWorkHours: string;
  monthlyWorkHours: string;
  compensationPreview: string;
  approvedCompensation: string;
  compensationHistory: string;
  month: string;
  year: string;
  coach: string;
  allCoaches: string;
  workStatus: string;
  compensationStatus: string;
  allStatuses: string;
  applyFilters: string;
  exportPdf: string;
  exportExcel: string;
  exporting: string;
  exportFailed: string;
  exportSessionExpired: string;
  exportReady: string;
  chooseCoach: string;
  empty: string;
  incompletePreview: string;
  previewBanner: string;
  approvedHours: string;
  submittedHours: string;
  rejectedHours: string;
  recordedHours: string;
  approvedMinutes: string;
  submittedMinutes: string;
  rejectedMinutes: string;
  recordedMinutes: string;
  minutesCanonical: string;
  minorUnits: string;
  recordCount: string;
  coachName: string;
  trainingDate: string;
  trainingSession: string;
  group: string;
  startTime: string;
  endTime: string;
  duration: string;
  status: string;
  review: string;
  model: string;
  currency: string;
  agreements: string;
  fixed: string;
  hourly: string;
  perTraining: string;
  previewTotal: string;
  calculationStatus: string;
  warnings: string;
  approvedTotal: string;
  approvedAt: string;
  approver: string;
  version: string;
  snapshot: string;
  replacement: string;
  currentApproved: string;
  originalAmount: string;
  replacementAmount: string;
  correctionReason: string;
  actor: string;
  timestamp: string;
  auditAction: string;
  organization: string;
  period: string;
  timeZone: string;
  generatedAt: string;
  summary: string;
  details: string;
  reviewItems: string;
  historicalVersions: string;
  auditEvents: string;
  workHoursReport: string;
  previewReport: string;
  approvedReport: string;
  historyReport: string;
  notApproved: string;
  historyNotPayable: string;
  noCurrentApproved: string;
  page: string;
  approved: string;
  submitted: string;
  rejected: string;
  draft: string;
  superseded: string;
};

const EN: CoachReportMessages = {
  locale: "en",
  title: "Coaches & Staff Reports",
  description:
    "Download work-hour and compensation reports. Exports do not approve, pay, or change records.",
  navLabel: "Reports",
  reportType: "Report",
  individualWorkHours: "Individual Work Hours",
  monthlyWorkHours: "Monthly Work Hours Overview",
  compensationPreview: "Monthly Compensation Preview",
  approvedCompensation: "Approved Compensation",
  compensationHistory: "Compensation History",
  month: "Month",
  year: "Year",
  coach: "Coach",
  allCoaches: "All coaches",
  workStatus: "Work-record status",
  compensationStatus: "Compensation status",
  allStatuses: "All statuses",
  applyFilters: "Apply filters",
  exportPdf: "Export PDF",
  exportExcel: "Export Excel",
  exporting: "Preparing export…",
  exportFailed: "The export could not be prepared.",
  exportSessionExpired: "Sign in again to export reports.",
  exportReady: "Export downloaded.",
  chooseCoach: "Select a coach for the individual work-hours report.",
  empty: "No records match the selected filters.",
  incompletePreview:
    "Compensation configuration is incomplete. Preview totals are not shown as zero compensation.",
  previewBanner: "PREVIEW – NOT APPROVED",
  approvedHours: "Approved hours",
  submittedHours: "Submitted hours",
  rejectedHours: "Rejected hours",
  recordedHours: "Total recorded hours",
  approvedMinutes: "Approved minutes",
  submittedMinutes: "Submitted minutes",
  rejectedMinutes: "Rejected minutes",
  recordedMinutes: "Total recorded minutes",
  minutesCanonical: "Totals are calculated in minutes and shown as hours and minutes.",
  minorUnits: "minor units",
  recordCount: "Records",
  coachName: "Coach",
  trainingDate: "Training date",
  trainingSession: "Training session",
  group: "Group",
  startTime: "Start",
  endTime: "End",
  duration: "Duration (minutes)",
  status: "Status",
  review: "Review",
  model: "Model",
  currency: "Currency",
  agreements: "Agreement versions",
  fixed: "Fixed",
  hourly: "Hourly",
  perTraining: "Per training",
  previewTotal: "Preview total",
  calculationStatus: "Calculation status",
  warnings: "Review warnings",
  approvedTotal: "Approved total",
  approvedAt: "Approved at",
  approver: "Approver",
  version: "Version",
  snapshot: "Snapshot",
  replacement: "Replacement",
  currentApproved: "Current Approved Compensation",
  originalAmount: "Original amount",
  replacementAmount: "Replacement amount",
  correctionReason: "Correction reason",
  actor: "Actor",
  timestamp: "Timestamp",
  auditAction: "Audit action",
  organization: "Organization",
  period: "Reporting period",
  timeZone: "Club timezone",
  generatedAt: "Generated",
  summary: "Summary",
  details: "Detailed Work Records",
  reviewItems: "Review Items",
  historicalVersions: "Historical Versions",
  auditEvents: "Audit Events",
  workHoursReport: "Work Hours Report",
  previewReport: "Compensation Preview – Not Approved",
  approvedReport: "Approved Compensation Report",
  historyReport: "Compensation History",
  notApproved: "PREVIEW – NOT APPROVED",
  historyNotPayable:
    "This history listing is not a payable compensation total.",
  noCurrentApproved: "No currently approved compensation matches these filters.",
  page: "Page",
  approved: "Approved",
  submitted: "Submitted",
  rejected: "Rejected",
  draft: "Draft",
  superseded: "Superseded",
};

const HR: CoachReportMessages = {
  ...EN,
  locale: "hr",
  title: "Izvještaji trenera i osoblja",
  description:
    "Preuzmite izvještaje o radnim satima i naknadama. Izvoz ne odobrava, ne plaća i ne mijenja zapise.",
  navLabel: "Izvještaji",
  reportType: "Izvještaj",
  individualWorkHours: "Radni sati trenera",
  monthlyWorkHours: "Mjesečni pregled radnih sati",
  compensationPreview: "Mjesečni pregled naknade",
  approvedCompensation: "Odobrene naknade",
  compensationHistory: "Povijest naknada",
  month: "Mjesec",
  year: "Godina",
  coach: "Trener",
  allCoaches: "Svi treneri",
  workStatus: "Status zapisa",
  compensationStatus: "Status naknade",
  allStatuses: "Svi statusi",
  applyFilters: "Primijeni filtre",
  exportPdf: "Izvezi PDF",
  exportExcel: "Izvezi Excel",
  exporting: "Priprema izvoza…",
  exportFailed: "Izvoz nije moguće pripremiti.",
  exportSessionExpired: "Prijavite se ponovno za izvoz izvještaja.",
  exportReady: "Izvoz je preuzet.",
  chooseCoach: "Odaberite trenera za pojedinačni izvještaj radnih sati.",
  empty: "Nema zapisa za odabrane filtre.",
  incompletePreview:
    "Konfiguracija naknade nije potpuna. Pregled se ne prikazuje kao nulta naknada.",
  previewBanner: "PREGLED – NIJE ODOBRENO",
  approvedHours: "Odobreni sati",
  submittedHours: "Predani sati",
  rejectedHours: "Odbijeni sati",
  recordedHours: "Ukupno evidentirani sati",
  approvedMinutes: "Odobrene minute",
  submittedMinutes: "Predane minute",
  rejectedMinutes: "Odbijene minute",
  recordedMinutes: "Ukupno evidentirane minute",
  minutesCanonical: "Zbrojevi se računaju u minutama i prikazuju kao sati i minute.",
  minorUnits: "najmanje jedinice",
  recordCount: "Zapisi",
  coachName: "Trener",
  trainingDate: "Datum treninga",
  trainingSession: "Trening",
  group: "Grupa",
  startTime: "Početak",
  endTime: "Kraj",
  duration: "Trajanje (minute)",
  status: "Status",
  review: "Pregled",
  model: "Model",
  currency: "Valuta",
  agreements: "Verzije ugovora",
  fixed: "Fiksno",
  hourly: "Po satu",
  perTraining: "Po treningu",
  previewTotal: "Ukupno pregled",
  calculationStatus: "Status izračuna",
  warnings: "Upozorenja",
  approvedTotal: "Odobreni iznos",
  approvedAt: "Odobreno",
  approver: "Odobrio",
  version: "Verzija",
  snapshot: "Snimka",
  replacement: "Zamjena",
  currentApproved: "Trenutno odobrene naknade",
  originalAmount: "Izvorni iznos",
  replacementAmount: "Zamjenski iznos",
  correctionReason: "Razlog ispravka",
  actor: "Korisnik",
  timestamp: "Vrijeme",
  auditAction: "Radnja",
  organization: "Organizacija",
  period: "Razdoblje",
  timeZone: "Vremenska zona kluba",
  generatedAt: "Izrađeno",
  summary: "Sažetak",
  details: "Detaljni zapisi rada",
  reviewItems: "Stavke za pregled",
  historicalVersions: "Povijesne verzije",
  auditEvents: "Revizijski događaji",
  workHoursReport: "Izvještaj o radnim satima",
  previewReport: "Pregled naknade – nije odobreno",
  approvedReport: "Izvještaj o odobrenim naknadama",
  historyReport: "Povijest naknada",
  notApproved: "PREGLED – NIJE ODOBRENO",
  historyNotPayable: "Ovaj povijesni popis nije iznos za isplatu.",
  noCurrentApproved: "Nema trenutno odobrenih naknada za ove filtre.",
  page: "Stranica",
  approved: "Odobreno",
  submitted: "Predano",
  rejected: "Odbijeno",
  draft: "Nacrt",
  superseded: "Zamijenjeno",
};

export function coachReportMessages(
  locale?: string | null,
  terminology?: string | null
): CoachReportMessages {
  const resolved = locale === "hr" ? "hr" : "en";
  const base = resolved === "hr" ? HR : EN;
  const staff = resolveCoachTerminology(terminology, resolved);
  if (staff.key === "coach") return base;
  return {
    ...base,
    title: staff.reportsTitle,
    coach: staff.singular,
    coachName: staff.singular,
    allCoaches: staff.all,
    chooseCoach: staff.chooseForReport,
    individualWorkHours:
      resolved === "hr" ? staff.workHoursTitle : "Individual Work Hours",
    workHoursReport: staff.workHoursReport,
    previewReport:
      resolved === "hr"
        ? `${staff.compensationPreviewTitle} – nije odobreno`
        : `${staff.compensationPreviewTitle} – Not Approved`,
    approvedReport: staff.compensationReport,
    historyReport: staff.compensationHistory,
  };
}
