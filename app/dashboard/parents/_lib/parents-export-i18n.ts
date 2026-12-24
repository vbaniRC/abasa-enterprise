/**
 * Parents PDF and Excel export copy.
 * This release outputs English. Croatian copy is catalogued for a later
 * language switch and is not selected here.
 */

import type { ParentsPrintColumnId } from "@/app/dashboard/parents/_lib/parents-print-columns";

export const PARENTS_EXPORT_LOCALES = ["en", "hr"] as const;

export type ParentsExportLocale = (typeof PARENTS_EXPORT_LOCALES)[number];

export const PARENTS_EXPORT_DEFAULT_LOCALE: ParentsExportLocale = "en";

export type ParentsExportMessages = {
  locale: ParentsExportLocale;
  htmlLang: string;
  brand: "ABASA";
  reportTitle: string;
  documentTitleSuffix: string;
  club: string;
  search: string;
  allParents: string;
  reportDate: string;
  totalParents: string;
  emptyParents: string;
  backToParents: string;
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
  columns: Record<ParentsPrintColumnId, string>;
};

const EN: ParentsExportMessages = {
  locale: "en",
  htmlLang: "en",
  brand: "ABASA",
  reportTitle: "PARENTS & GUARDIANS DIRECTORY",
  documentTitleSuffix: "parents and guardians directory",
  club: "Club",
  search: "Search",
  allParents: "All parents",
  reportDate: "Report Date",
  totalParents: "Total Parents",
  emptyParents: "No parents match the current filters.",
  backToParents: "Back to parents",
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
    children: "Linked Members",
    relationship: "Relationship",
    created: "Created Date",
  },
};

const HR: ParentsExportMessages = {
  locale: "hr",
  htmlLang: "hr",
  brand: "ABASA",
  reportTitle: "POPIS RODITELJA I SKRBNIKA",
  documentTitleSuffix: "popis roditelja i skrbnika",
  club: "Klub",
  search: "Pretraga",
  allParents: "Svi roditelji",
  reportDate: "Datum izrade",
  totalParents: "Ukupno roditelja",
  emptyParents: "Nema roditelja koji odgovaraju trenutačnim filtrima.",
  backToParents: "Natrag na roditelje",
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
    children: "Povezani članovi",
    relationship: "Odnos",
    created: "Datum unosa",
  },
};

const CATALOG: Record<ParentsExportLocale, ParentsExportMessages> = {
  en: EN,
  hr: HR,
};

export function isParentsExportLocale(
  value: string
): value is ParentsExportLocale {
  return (PARENTS_EXPORT_LOCALES as readonly string[]).includes(value);
}

export function resolveParentsExportLocale(
  value?: string | null
): ParentsExportLocale {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (isParentsExportLocale(normalized)) return normalized;
  return PARENTS_EXPORT_DEFAULT_LOCALE;
}

export function parentsExportMessages(
  locale?: string | null
): ParentsExportMessages {
  return CATALOG[resolveParentsExportLocale(locale)];
}
