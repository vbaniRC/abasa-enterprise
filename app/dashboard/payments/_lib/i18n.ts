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
