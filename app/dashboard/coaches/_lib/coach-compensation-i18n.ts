/**
 * C5a compensation configuration copy.
 * Dashboard currently renders English. Croatian copy follows the coaches catalog.
 */

import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export type CoachCompensationMessages = {
  title: string;
  description: string;
  navLabel: string;
  overview: string;
  coach: string;
  model: string;
  rates: string;
  currency: string;
  effectiveDate: string;
  status: string;
  action: string;
  manage: string;
  active: string;
  scheduled: string;
  expired: string;
  voided: string;
  notConfigured: string;
  notConfiguredHint: string;
  configuration: string;
  history: string;
  audit: string;
  monthlyAmount: string;
  hourlyRate: string;
  perTrainingRate: string;
  combinedComponents: string;
  useMonthly: string;
  useHourly: string;
  usePerTraining: string;
  effectiveStart: string;
  effectiveEnd: string;
  optionalEnd: string;
  adminNote: string;
  save: string;
  endAgreement: string;
  voidScheduled: string;
  confirmCreate: string;
  confirmEnd: string;
  confirmVoid: string;
  historyHint: string;
  noHistory: string;
  noAudit: string;
  previousPage: string;
  nextPage: string;
  boundaryNote: string;
  combinedNote: string;
  perTrainingNote: string;
  empty: string;
  actor: string;
  changedAt: string;
  period: string;
  openEnded: string;
};

const EN: CoachCompensationMessages = {
  title: "Coach Compensation",
  description:
    "Configure compensation agreements for coaches. This page stores rates only. It does not calculate, approve, or pay compensation.",
  navLabel: "Compensation",
  overview: "Compensation overview",
  coach: "Coach",
  model: "Compensation model",
  rates: "Configured rates",
  currency: "Currency",
  effectiveDate: "Effective date",
  status: "Status",
  action: "Action",
  manage: "View or manage",
  active: "Active",
  scheduled: "Scheduled",
  expired: "Expired",
  voided: "Voided",
  notConfigured: "Not configured",
  notConfiguredHint: "A coach without an agreement remains a valid coach.",
  configuration: "Compensation configuration",
  history: "Agreement history",
  audit: "Audit history",
  monthlyAmount: "Monthly amount",
  hourlyRate: "Hourly rate",
  perTrainingRate: "Amount per training",
  combinedComponents: "Combined components",
  useMonthly: "Fixed monthly amount",
  useHourly: "Hourly rate",
  usePerTraining: "Per-training amount",
  effectiveStart: "Effective start date",
  effectiveEnd: "Effective end date",
  optionalEnd: "Optional end date",
  adminNote: "Administrative note",
  save: "Save agreement",
  endAgreement: "End agreement",
  voidScheduled: "Void scheduled agreement",
  confirmCreate:
    "Save this compensation agreement? A rate change creates a new version and preserves the previous agreement.",
  confirmEnd: "End this agreement on the selected date? Historical records stay available.",
  confirmVoid:
    "Void this scheduled agreement? It will remain in history and will not become active.",
  historyHint: "Historical configurations are view-only.",
  noHistory: "No compensation agreements have been recorded for this coach.",
  noAudit: "No compensation changes have been recorded.",
  previousPage: "Previous",
  nextPage: "Next",
  boundaryNote:
    "Agreements store configured rates. They are not payment obligations, invoices, or payroll records.",
  combinedNote:
    "Combined agreements store each enabled component separately. Future monthly calculation must define how those components interact before any amount is calculated.",
  perTrainingNote:
    "A per-training rate does not make every scheduled session payable. Canceled sessions and unapproved work records are not treated as payable here.",
  empty: "No coaches in this club.",
  actor: "Actor",
  changedAt: "Changed",
  period: "Effective period",
  openEnded: "Open",
};

const HR: CoachCompensationMessages = {
  title: "Naknade trenera",
  description:
    "Konfiguracija ugovora o naknadi za trenere. Ova stranica sprema samo stope. Ne izračunava, ne odobrava i ne isplaćuje naknadu.",
  navLabel: "Naknade",
  overview: "Pregled naknada",
  coach: "Trener",
  model: "Model naknade",
  rates: "Konfigurirane stope",
  currency: "Valuta",
  effectiveDate: "Datum stupanja na snagu",
  status: "Status",
  action: "Radnja",
  manage: "Pregled ili uređivanje",
  active: "Aktivno",
  scheduled: "Zakazano",
  expired: "Isteklo",
  voided: "Poništeno",
  notConfigured: "Nije konfigurirano",
  notConfiguredHint: "Trener bez ugovora ostaje valjan trener.",
  configuration: "Konfiguracija naknade",
  history: "Povijest ugovora",
  audit: "Povijest izmjena",
  monthlyAmount: "Mjesečni iznos",
  hourlyRate: "Satnica",
  perTrainingRate: "Iznos po treningu",
  combinedComponents: "Kombinirane komponente",
  useMonthly: "Fiksni mjesečni iznos",
  useHourly: "Satnica",
  usePerTraining: "Iznos po treningu",
  effectiveStart: "Datum početka",
  effectiveEnd: "Datum završetka",
  optionalEnd: "Neobavezni datum završetka",
  adminNote: "Administrativna napomena",
  save: "Spremi ugovor",
  endAgreement: "Završi ugovor",
  voidScheduled: "Poništi zakazani ugovor",
  confirmCreate:
    "Spremiti ovaj ugovor o naknadi? Promjena stope stvara novu verziju i čuva prethodni ugovor.",
  confirmEnd: "Završiti ovaj ugovor na odabrani datum? Povijesni zapisi ostaju dostupni.",
  confirmVoid:
    "Poništiti ovaj zakazani ugovor? Ostat će u povijesti i neće postati aktivan.",
  historyHint: "Povijesne konfiguracije mogu se samo pregledavati.",
  noHistory: "Za ovog trenera nema evidentiranih ugovora o naknadi.",
  noAudit: "Nema evidentiranih izmjena naknade.",
  previousPage: "Prethodna",
  nextPage: "Sljedeća",
  boundaryNote:
    "Ugovori spremaju konfigurirane stope. Nisu obveze plaćanja, računi ni obračun plaća.",
  combinedNote:
    "Kombinirani ugovori spremaju svaku uključenu komponentu zasebno. Budući mjesečni izračun mora definirati kako se te komponente kombiniraju prije bilo kakvog izračuna.",
  perTrainingNote:
    "Stopa po treningu ne znači da je svaki zakazani termin plativ. Otkazani termini i neodobreni radni unosi ovdje se ne tretiraju kao plativi.",
  empty: "Nema trenera u ovom klubu.",
  actor: "Korisnik",
  changedAt: "Izmijenjeno",
  period: "Razdoblje",
  openEnded: "Otvoreno",
};

export function coachCompensationMessages(
  locale: "en" | "hr" = "en",
  terminology?: string | null
): CoachCompensationMessages {
  const base = locale === "hr" ? HR : EN;
  const staff = resolveCoachTerminology(terminology, locale);
  if (staff.key === "coach") return base;
  return {
    ...base,
    title: staff.compensationTitle,
    coach: staff.singular,
    description:
      locale === "hr"
        ? `Konfiguracija ugovora o naknadi za ${staff.accusativePlural}. Ova stranica sprema samo stope. Ne izračunava, ne odobrava i ne isplaćuje naknadu.`
        : `Configure compensation agreements for ${staff.pluralLower}. This page stores rates only. It does not calculate, approve, or pay compensation.`,
    notConfiguredHint:
      locale === "hr"
        ? `${staff.singular} bez ugovora ostaje valjan ${staff.singularLower}.`
        : `A ${staff.singularLower} without an agreement remains a valid ${staff.singularLower}.`,
    noHistory:
      locale === "hr"
        ? `Za ovog ${staff.accusativeSingular} nema evidentiranih ugovora o naknadi.`
        : `No compensation agreements have been recorded for this ${staff.singularLower}.`,
    empty: staff.emptyDirectory,
  };
}
