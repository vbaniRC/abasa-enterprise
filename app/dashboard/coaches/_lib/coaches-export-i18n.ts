/**
 * Coaches PDF and Excel export copy.
 * This release outputs English. Croatian copy is catalogued for a later
 * language switch and is not selected here.
 */

import type { CoachesPrintColumnId } from "@/app/dashboard/coaches/_lib/coaches-print-columns";
import { resolveCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology";

export const COACHES_EXPORT_LOCALES = ["en", "hr"] as const;

export type CoachesExportLocale = (typeof COACHES_EXPORT_LOCALES)[number];

export const COACHES_EXPORT_DEFAULT_LOCALE: CoachesExportLocale = "en";

export type CoachesExportMessages = {
  locale: CoachesExportLocale;
  htmlLang: string;
  brand: "ABASA";
  reportTitle: string;
  documentTitleSuffix: string;
  club: string;
  search: string;
  allCoaches: string;
  reportDate: string;
  totalCoaches: string;
  emptyCoaches: string;
  backToCoaches: string;
  printOrSavePdf: string;
  customizePdfReport: string;
  customizeExcelReport: string;
  selectColumnsAndOrder: string;
  selectAll: string;
  clearSelection: string;
  moveUp: string;
  moveDown: string;
  cancel: string;
  previewPdf: string;
  exportToExcel: string;
  selectedColumnsPreview: string;
  selectAtLeastOneColumn: string;
  closePdfDialog: string;
  closeExcelDialog: string;
  moveColumnUp: (label: string) => string;
  moveColumnDown: (label: string) => string;
  columns: Record<CoachesPrintColumnId, string>;
};

const EN: CoachesExportMessages = {
  locale: "en",
  htmlLang: "en",
  brand: "ABASA",
  reportTitle: "COACHES DIRECTORY",
  documentTitleSuffix: "coaches directory",
  club: "Club",
  search: "Filters",
  allCoaches: "All coaches",
  reportDate: "Report Date",
  totalCoaches: "Total Coaches",
  emptyCoaches: "No coaches match the current filters.",
  backToCoaches: "Back to coaches",
  printOrSavePdf: "Print or Save PDF",
  customizePdfReport: "Customize PDF Report",
  customizeExcelReport: "Customize Excel Report",
  selectColumnsAndOrder: "Select the columns and their order.",
  selectAll: "Select All",
  clearSelection: "Clear Selection",
  moveUp: "Move Up",
  moveDown: "Move Down",
  cancel: "Cancel",
  previewPdf: "Preview PDF",
  exportToExcel: "Export to Excel",
  selectedColumnsPreview: "Selected columns",
  selectAtLeastOneColumn: "Select at least one column.",
  closePdfDialog: "Close PDF report customization",
  closeExcelDialog: "Close Excel report customization",
  moveColumnUp: (label) => `Move ${label} up`,
  moveColumnDown: (label) => `Move ${label} down`,
  columns: {
    name: "Full Name",
    email: "Email",
    phone: "Phone",
    programs: "Programs",
    groups: "Groups",
    status: "Status",
  },
};

const HR: CoachesExportMessages = {
  locale: "hr",
  htmlLang: "hr",
  brand: "ABASA",
  reportTitle: "POPIS TRENERA",
  documentTitleSuffix: "popis trenera",
  club: "Klub",
  search: "Filtri",
  allCoaches: "Svi treneri",
  reportDate: "Datum izrade",
  totalCoaches: "Ukupno trenera",
  emptyCoaches: "Nema trenera koji odgovaraju trenutačnim filtrima.",
  backToCoaches: "Natrag na trenere",
  printOrSavePdf: "Ispiši ili spremi PDF",
  customizePdfReport: "Prilagodi PDF izvještaj",
  customizeExcelReport: "Prilagodi Excel izvještaj",
  selectColumnsAndOrder: "Odaberite stupce i njihov redoslijed.",
  selectAll: "Odaberi sve",
  clearSelection: "Poništi odabir",
  moveUp: "Gore",
  moveDown: "Dolje",
  cancel: "Odustani",
  previewPdf: "Pregled PDF-a",
  exportToExcel: "Izvezi u Excel",
  selectedColumnsPreview: "Pregled odabranih stupaca",
  selectAtLeastOneColumn: "Odaberite najmanje jedan stupac.",
  closePdfDialog: "Zatvori prilagodbu PDF izvještaja",
  closeExcelDialog: "Zatvori prilagodbu Excel izvještaja",
  moveColumnUp: (label) => `Pomakni ${label} gore`,
  moveColumnDown: (label) => `Pomakni ${label} dolje`,
  columns: {
    name: "Ime i prezime",
    email: "E-mail",
    phone: "Telefon",
    programs: "Programi",
    groups: "Grupe",
    status: "Status",
  },
};

const CATALOG: Record<CoachesExportLocale, CoachesExportMessages> = {
  en: EN,
  hr: HR,
};

export function isCoachesExportLocale(
  value: string
): value is CoachesExportLocale {
  return (COACHES_EXPORT_LOCALES as readonly string[]).includes(value);
}

export function resolveCoachesExportLocale(
  value?: string | null
): CoachesExportLocale {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (isCoachesExportLocale(normalized)) return normalized;
  return COACHES_EXPORT_DEFAULT_LOCALE;
}

export function coachesExportMessages(
  locale?: string | null,
  terminology?: string | null
): CoachesExportMessages {
  const resolved = resolveCoachesExportLocale(locale);
  const base = CATALOG[resolved];
  const staff = resolveCoachTerminology(terminology, resolved);
  if (staff.key === "coach") return base;
  return {
    ...base,
    reportTitle: staff.directoryReportTitle,
    documentTitleSuffix: staff.directoryDocumentSuffix,
    allCoaches: staff.all,
    totalCoaches: staff.totalCount,
    emptyCoaches: staff.emptyExport,
    backToCoaches: staff.back,
  };
}
