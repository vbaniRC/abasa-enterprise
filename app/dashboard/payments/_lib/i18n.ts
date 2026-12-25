export const PAYMENTS_EXPORT_LOCALES = ["en", "hr"] as const;
export type PaymentsExportLocale = (typeof PAYMENTS_EXPORT_LOCALES)[number];

export type PaymentsExportMessages = {
  locale: PaymentsExportLocale;
  htmlLang: string;
  brand: "ABASA";
  reportTitle: string;
  club: string;
  period: string;
  currency: string;
  totalCharged: string;
  totalCollected: string;
  outstanding: string;
  overdue: string;
  collectionRate: string;
  vatSummary: string;
  member: string;
  status: string;
  method: string;
  empty: string;
};

const EN: PaymentsExportMessages = {
  locale: "en",
  htmlLang: "en",
  brand: "ABASA",
  reportTitle: "Membership Payments",
  club: "Club",
  period: "Billing period",
  currency: "Currency",
  totalCharged: "Total charged",
  totalCollected: "Total collected",
  outstanding: "Outstanding balance",
  overdue: "Overdue balance",
  collectionRate: "Collection rate",
  vatSummary: "VAT summary",
  member: "Member",
  status: "Status",
  method: "Payment method",
  empty: "No financial records for the selected filters.",
};

const HR: PaymentsExportMessages = {
  locale: "hr",
  htmlLang: "hr",
  brand: "ABASA",
  reportTitle: "Članarine i uplate",
  club: "Klub",
  period: "Obračunsko razdoblje",
  currency: "Valuta",
  totalCharged: "Ukupno zaduženo",
  totalCollected: "Ukupno naplaćeno",
  outstanding: "Otvoreno stanje",
  overdue: "Dospjelo stanje",
  collectionRate: "Stopa naplate",
  vatSummary: "PDV sažetak",
  member: "Član",
  status: "Status",
  method: "Način plaćanja",
  empty: "Nema financijskih zapisa za odabrane filtre.",
};

export function resolvePaymentsExportLocale(
  locale?: string | null
): PaymentsExportLocale {
  return locale?.toLowerCase().startsWith("hr") ? "hr" : "en";
}

export function paymentsExportMessages(
  locale?: string | null
): PaymentsExportMessages {
  return resolvePaymentsExportLocale(locale) === "hr" ? HR : EN;
}

/** Matches the application document language in `app/layout.tsx`. */
export const PAYMENTS_APPLICATION_LOCALE = "en";

export type PaymentsCalendarMessages = {
  locale: PaymentsExportLocale;
  openCalendar: string;
  previousMonth: string;
  nextMonth: string;
  clearDate: string;
  invalidDate: string;
  impossibleDate: string;
  months: readonly string[];
  weekdays: readonly string[];
};

const EN_CALENDAR: PaymentsCalendarMessages = {
  locale: "en",
  openCalendar: "Open calendar",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  clearDate: "Clear date",
  invalidDate: "Enter a date as DD.MM.YYYY.",
  impossibleDate: "Enter a valid calendar date.",
  months: [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ],
  weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

const HR_CALENDAR: PaymentsCalendarMessages = {
  locale: "hr",
  openCalendar: "Otvori kalendar",
  previousMonth: "Prethodni mjesec",
  nextMonth: "Sljedeći mjesec",
  clearDate: "Očisti datum",
  invalidDate: "Unesite datum kao DD.MM.GGGG.",
  impossibleDate: "Unesite valjani kalendarski datum.",
  months: [
    "siječanj",
    "veljača",
    "ožujak",
    "travanj",
    "svibanj",
    "lipanj",
    "srpanj",
    "kolovoz",
    "rujan",
    "listopad",
    "studeni",
    "prosinac",
  ],
  weekdays: ["pon", "uto", "sri", "čet", "pet", "sub", "ned"],
};

export function resolvePaymentsApplicationLocale(
  documentLang?: string | null
): PaymentsExportLocale {
  return resolvePaymentsExportLocale(documentLang || PAYMENTS_APPLICATION_LOCALE);
}

export function paymentsCalendarMessages(
  locale?: string | null
): PaymentsCalendarMessages {
  return resolvePaymentsApplicationLocale(locale) === "hr" ? HR_CALENDAR : EN_CALENDAR;
}
