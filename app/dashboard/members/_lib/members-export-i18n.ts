/**
 * Members PDF and Excel export copy.
 * The application shell is English (`html lang="en"`). Export reports follow
 * that language. Croatian copy is catalogued for a later language switch and
 * is not selected in this version.
 */

import type { MembersPrintColumnId } from "@/app/dashboard/members/_lib/members-print-columns";

export const MEMBERS_EXPORT_LOCALES = ["en", "hr"] as const;

export type MembersExportLocale = (typeof MEMBERS_EXPORT_LOCALES)[number];

/** Matches the application document language. */
export const MEMBERS_EXPORT_DEFAULT_LOCALE: MembersExportLocale = "en";

export type MembersExportMessages = {
  locale: MembersExportLocale;
  htmlLang: string;
  brand: "ABASA";
  reportTitle: string;
  documentTitleSuffix: string;
  club: string;
  programme: string;
  group: string;
  reportDate: string;
  totalMembers: string;
  allProgrammes: string;
  allGroups: string;
  emptyMembers: string;
  backToMembers: string;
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
  printByGroups: string;
  selectAtLeastOneGroup: string;
  closePdfDialog: string;
  closeExcelDialog: string;
  moveColumnUp: (label: string) => string;
  moveColumnDown: (label: string) => string;
  columns: Record<MembersPrintColumnId, string>;
  statusActive: string;
  statusInactive: string;
  genderFemale: string;
  genderMale: string;
  genderOther: string;
};

const EN: MembersExportMessages = {
  locale: "en",
  htmlLang: "en",
  brand: "ABASA",
  reportTitle: "MEMBERS DIRECTORY",
  documentTitleSuffix: "members directory",
  club: "Club",
  programme: "Programme",
  group: "Group",
  reportDate: "Report Date",
  totalMembers: "Total Members",
  allProgrammes: "All programmes",
  allGroups: "All groups",
  emptyMembers: "No members match the current filters.",
  backToMembers: "Back to members",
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
  printByGroups: "Print by Groups",
  selectAtLeastOneGroup: "Select at least one group to print by groups.",
  closePdfDialog: "Close PDF report customization",
  closeExcelDialog: "Close Excel report customization",
  moveColumnUp: (label) => `Move ${label} up`,
  moveColumnDown: (label) => `Move ${label} down`,
  columns: {
    name: "Full Name",
    email: "Email",
    phone: "Phone",
    status: "Membership Status",
    joined: "Join Date",
    code: "Member Code",
    birthdate: "Date of Birth",
    gender: "Gender",
    address: "Address",
  },
  statusActive: "Active",
  statusInactive: "Inactive",
  genderFemale: "Female",
  genderMale: "Male",
  genderOther: "Other",
};

const HR: MembersExportMessages = {
  locale: "hr",
  htmlLang: "hr",
  brand: "ABASA",
  reportTitle: "POPIS ČLANOVA",
  documentTitleSuffix: "popis članova",
  club: "Klub",
  programme: "Program",
  group: "Grupa",
  reportDate: "Datum izrade",
  totalMembers: "Ukupno članova",
  allProgrammes: "Svi programi",
  allGroups: "Sve grupe",
  emptyMembers: "Nema članova koji odgovaraju trenutačnim filtrima.",
  backToMembers: "Natrag na članove",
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
  printByGroups: "Print by Groups",
  selectAtLeastOneGroup: "Odaberite najmanje jednu grupu za ispis po grupama.",
  closePdfDialog: "Zatvori prilagodbu PDF izvještaja",
  closeExcelDialog: "Zatvori prilagodbu Excel izvještaja",
  moveColumnUp: (label) => `Pomakni ${label} gore`,
  moveColumnDown: (label) => `Pomakni ${label} dolje`,
  columns: {
    name: "Ime i prezime",
    email: "E-mail",
    phone: "Telefon",
    status: "Status članstva",
    joined: "Datum učlanjenja",
    code: "Šifra člana",
    birthdate: "Datum rođenja",
    gender: "Spol",
    address: "Adresa",
  },
  statusActive: "Aktivan",
  statusInactive: "Neaktivan",
  genderFemale: "Ženski",
  genderMale: "Muški",
  genderOther: "Ostalo",
};

const CATALOG: Record<MembersExportLocale, MembersExportMessages> = {
  en: EN,
  hr: HR,
};

export function isMembersExportLocale(
  value: string
): value is MembersExportLocale {
  return (MEMBERS_EXPORT_LOCALES as readonly string[]).includes(value);
}

export function resolveMembersExportLocale(
  value?: string | null
): MembersExportLocale {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (isMembersExportLocale(normalized)) return normalized;
  return MEMBERS_EXPORT_DEFAULT_LOCALE;
}

export function membersExportMessages(
  locale?: string | null
): MembersExportMessages {
  return CATALOG[resolveMembersExportLocale(locale)];
}
