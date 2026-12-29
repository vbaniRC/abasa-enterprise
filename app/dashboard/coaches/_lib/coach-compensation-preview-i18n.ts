/**
 * C5b monthly compensation preview copy.
 * Dashboard currently renders English. Croatian copy follows the coaches catalog.
 */

import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export type CoachCompensationPreviewMessages = {
  title: string;
  description: string;
  navLabel: string;
  configurationLink: string;
  month: string;
  year: string;
  coach: string;
  allCoaches: string;
  status: string;
  allStatuses: string;
  applyFilters: string;
  summary: string;
  coachCount: string;
  calculatedCount: string;
  reviewCount: string;
  totalsByCurrency: string;
  approvedHours: string;
  eligibleSessions: string;
  coachOverview: string;
  model: string;
  currency: string;
  fixedComponent: string;
  hourlyComponent: string;
  perTrainingComponent: string;
  totalPreview: string;
  viewDetails: string;
  details: string;
  selectedMonth: string;
  agreements: string;
  effectiveDates: string;
  ratesUsed: string;
  approvedRecords: string;
  approvedMinutes: string;
  proration: string;
  rounding: string;
  componentSubtotals: string;
  warnings: string;
  empty: string;
  previousPage: string;
  nextPage: string;
  previewNote: string;
  prorationNote: string;
  roundingNote: string;
  additiveNote: string;
  timezone: string;
  noAmount: string;
  calculated: string;
  noAgreement: string;
  noEligibleApprovedWork: string;
  missingAgreementCoverage: string;
  configurationConflict: string;
  reviewRequired: string;
  coveredDays: string;
  daysInMonth: string;
  unrounded: string;
  reportingDate: string;
  duration: string;
  session: string;
  usedForHourly: string;
  usedForTraining: string;
};

const EN: CoachCompensationPreviewMessages = {
  title: "Monthly Compensation Preview",
  description:
    "Preview calculated monthly compensation from compensation agreements and approved work records. This preview is not final and does not create a payment obligation.",
  navLabel: "Monthly Preview",
  configurationLink: "Compensation configuration",
  month: "Month",
  year: "Year",
  coach: "Coach",
  allCoaches: "All coaches",
  status: "Calculation status",
  allStatuses: "All statuses",
  applyFilters: "Apply filters",
  summary: "Monthly summary",
  coachCount: "Coaches",
  calculatedCount: "Calculated previews",
  reviewCount: "Requiring review",
  totalsByCurrency: "Preview compensation by currency",
  approvedHours: "Approved work hours used",
  eligibleSessions: "Eligible training sessions",
  coachOverview: "Coach overview",
  model: "Compensation model",
  currency: "Currency",
  fixedComponent: "Fixed component",
  hourlyComponent: "Hourly component",
  perTrainingComponent: "Per-training component",
  totalPreview: "Total preview amount",
  viewDetails: "View details",
  details: "Calculation details",
  selectedMonth: "Selected month",
  agreements: "Applicable agreement versions",
  effectiveDates: "Effective dates",
  ratesUsed: "Rates used",
  approvedRecords: "Approved work records used",
  approvedMinutes: "Approved minutes",
  proration: "Proration calculations",
  rounding: "Rounding",
  componentSubtotals: "Component subtotals",
  warnings: "Review warnings",
  empty: "No coaches match the selected filters.",
  previousPage: "Previous",
  nextPage: "Next",
  previewNote:
    "This preview can change if an agreement, work record, or training eligibility changes. It is not an approved financial record.",
  prorationNote:
    "Fixed monthly amounts are prorated by inclusive club-local calendar days in the selected month. Uncovered days are not paid. February and leap years use the actual number of days in the month.",
  roundingNote:
    "Hourly amounts are rounded once per coach, rate, and agreement segment. Fixed monthly amounts are rounded once per agreement segment. Rounding is half away from zero.",
  additiveNote:
    "Combined compensation adds each enabled component. The same approved session may contribute to both hourly and per-training amounts when both components are enabled.",
  timezone: "Club timezone",
  noAmount: "—",
  calculated: "Calculated",
  noAgreement: "No agreement",
  noEligibleApprovedWork: "No eligible approved work",
  missingAgreementCoverage: "Missing agreement coverage",
  configurationConflict: "Configuration conflict",
  reviewRequired: "Review required",
  coveredDays: "Covered days",
  daysInMonth: "Days in month",
  unrounded: "Exact fraction",
  reportingDate: "Reporting date",
  duration: "Duration",
  session: "Training session",
  usedForHourly: "Hourly",
  usedForTraining: "Per training",
};

const HR: CoachCompensationPreviewMessages = {
  title: "Mjesečni pregled naknade",
  description:
    "Pregled izračunate mjesečne naknade na temelju ugovora o naknadi i odobrenih radnih unosa. Ovaj pregled nije konačan i ne stvara obvezu plaćanja.",
  navLabel: "Mjesečni pregled",
  configurationLink: "Konfiguracija naknade",
  month: "Mjesec",
  year: "Godina",
  coach: "Trener",
  allCoaches: "Svi treneri",
  status: "Status izračuna",
  allStatuses: "Svi statusi",
  applyFilters: "Primijeni filtre",
  summary: "Mjesečni sažetak",
  coachCount: "Treneri",
  calculatedCount: "Izračunati pregledi",
  reviewCount: "Za pregled",
  totalsByCurrency: "Pregled naknade po valuti",
  approvedHours: "Korišteni odobreni radni sati",
  eligibleSessions: "Prihvatljivi treninzi",
  coachOverview: "Pregled trenera",
  model: "Model naknade",
  currency: "Valuta",
  fixedComponent: "Fiksna komponenta",
  hourlyComponent: "Satnica",
  perTrainingComponent: "Komponenta po treningu",
  totalPreview: "Ukupni iznos pregleda",
  viewDetails: "Prikaži detalje",
  details: "Detalji izračuna",
  selectedMonth: "Odabrani mjesec",
  agreements: "Primjenjive verzije ugovora",
  effectiveDates: "Datumi važenja",
  ratesUsed: "Korištene stope",
  approvedRecords: "Korišteni odobreni radni unosi",
  approvedMinutes: "Odobrene minute",
  proration: "Izračuni razmjernog dijela",
  rounding: "Zaokruživanje",
  componentSubtotals: "Međuzbrojevi komponenti",
  warnings: "Upozorenja za pregled",
  empty: "Nema trenera koji odgovaraju odabranim filtrima.",
  previousPage: "Prethodna",
  nextPage: "Sljedeća",
  previewNote:
    "Ovaj pregled može se promijeniti ako se promijeni ugovor, radni unos ili prihvatljivost treninga. Nije odobreni financijski zapis.",
  prorationNote:
    "Fiksni mjesečni iznosi razmjerno se računaju prema uključivim kalendarskim danima u klubskoj vremenskoj zoni. Nepokriveni dani se ne plaćaju. Veljača i prijestupne godine koriste stvarni broj dana u mjesecu.",
  roundingNote:
    "Satnica se zaokružuje jednom po treneru, stopi i segmentu ugovora. Fiksni mjesečni iznos zaokružuje se jednom po segmentu ugovora. Zaokruživanje je polovica od nule.",
  additiveNote:
    "Kombinirana naknada zbraja svaku uključenu komponentu. Isti odobreni termin može doprinijeti i satnici i iznosu po treningu kada su obje komponente uključene.",
  timezone: "Vremenska zona kluba",
  noAmount: "—",
  calculated: "Izračunato",
  noAgreement: "Nema ugovora",
  noEligibleApprovedWork: "Nema prihvatljivog odobrenog rada",
  missingAgreementCoverage: "Nedostaje pokrivenost ugovorom",
  configurationConflict: "Sukob konfiguracije",
  reviewRequired: "Potreban pregled",
  coveredDays: "Pokriveni dani",
  daysInMonth: "Dani u mjesecu",
  unrounded: "Točan razlomak",
  reportingDate: "Datum izvještaja",
  duration: "Trajanje",
  session: "Trening",
  usedForHourly: "Satnica",
  usedForTraining: "Po treningu",
};

export function coachCompensationPreviewMessages(
  locale: "en" | "hr" = "en",
  terminology?: string | null
): CoachCompensationPreviewMessages {
  const base = locale === "hr" ? HR : EN;
  const staff = resolveCoachTerminology(terminology, locale);
  if (staff.key === "coach") return base;
  return {
    ...base,
    title: staff.compensationPreviewTitle,
    coach: staff.singular,
    allCoaches: staff.all,
    coachCount: staff.countLabel,
    coachOverview: staff.overview,
    empty:
      locale === "hr"
        ? `Nema ${staff.genitivePlural} za odabrane filtre.`
        : `No ${staff.pluralLower} match the selected filters.`,
    roundingNote:
      locale === "hr"
        ? base.roundingNote
        : `Hourly amounts are rounded once per ${staff.singularLower}, rate, and agreement segment. Fixed monthly amounts are rounded once per agreement segment. Rounding is half away from zero.`,
  };
}
