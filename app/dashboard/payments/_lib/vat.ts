import {
  assertMinorUnits,
  divideRoundHalfAwayFromZero,
  parsePercentToBps,
} from "@/app/dashboard/payments/_lib/money";

export const VAT_TREATMENTS = [
  "VAT_APPLICABLE",
  "VAT_EXEMPT",
  "VAT_NOT_APPLICABLE",
  "ZERO_RATED",
] as const;

export type VatTreatment = (typeof VAT_TREATMENTS)[number];

export const VAT_CONFIRMATION_REQUIRED = "VAT configuration requires confirmation.";

export const VAT_LEGAL_DISCLAIMER =
  "ABASA VAT suggestions are not legal or tax advice. The club must confirm the treatment that applies to its jurisdiction, legal entity, and transactions.";

export type ClubClassification = "amateur" | "professional";

export type VatSuggestion = {
  countryCode: string | null;
  classification: ClubClassification | null;
  suggestedTreatment: VatTreatment | null;
  suggestedRateBps: number | null;
  verified: boolean;
  message: string;
  sourceReference: string | null;
  lastVerifiedOn: string | null;
};

export type VerifiedVatCatalogRow = {
  countryCode: string;
  vatCategory: string;
  suggestedRateBps: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  sourceReference: string;
  lastVerifiedOn: string;
  validityStatus: "verified" | "expired" | "unverified";
};

export type ClubVatConfiguration = {
  treatment: VatTreatment;
  category: string | null;
  rateBps: number;
  exemptionReason: string | null;
  priceIncludesVat: boolean;
  confirmed: boolean;
  effectiveFrom: string;
  version: number;
};

export type VatCalculation = {
  treatment: VatTreatment;
  rateBps: number;
  priceIncludesVat: boolean;
  taxableBaseMinor: number;
  vatAmountMinor: number;
  grossAmountMinor: number;
};

export function isVatTreatment(value: string): value is VatTreatment {
  return (VAT_TREATMENTS as readonly string[]).includes(value);
}

export function normalizeClubClassification(
  value: string | null | undefined
): ClubClassification | null {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (normalized === "amateur" || normalized === "professional") {
    return normalized;
  }
  return null;
}

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  CROATIA: "HR",
  HRVATSKA: "HR",
  GERMANY: "DE",
  DEUTSCHLAND: "DE",
  AUSTRIA: "AT",
  SLOVENIA: "SI",
  ITALY: "IT",
  HUNGARY: "HU",
  "BOSNIA AND HERZEGOVINA": "BA",
  SERBIA: "RS",
  "UNITED KINGDOM": "GB",
  "UNITED STATES": "US",
  FRANCE: "FR",
  SPAIN: "ES",
  NETHERLANDS: "NL",
  BELGIUM: "BE",
  SWITZERLAND: "CH",
  POLAND: "PL",
  CZECHIA: "CZ",
  "CZECH REPUBLIC": "CZ",
  IRELAND: "IE",
  PORTUGAL: "PT",
  SWEDEN: "SE",
  NORWAY: "NO",
  DENMARK: "DK",
  FINLAND: "FI",
};

export function normalizeCountryCode(
  value: string | null | undefined
): string | null {
  const normalized = value?.trim().toUpperCase() ?? "";
  if (!normalized) return null;
  if (/^[A-Z]{2}$/.test(normalized)) return normalized;
  return COUNTRY_NAME_TO_CODE[normalized] ?? null;
}

export function selectVatConfigurationForDate(
  current: ClubVatConfiguration | null,
  history: readonly ClubVatConfiguration[],
  onDate: string
): ClubVatConfiguration | null {
  const candidates = [...history, ...(current ? [current] : [])].filter(
    (config) => config.confirmed && config.effectiveFrom <= onDate
  );
  if (candidates.length === 0) return null;
  return candidates.reduce((latest, config) =>
    config.version >= latest.version ? config : latest
  );
}

export function suggestVatConfiguration(input: {
  countryCode: string | null | undefined;
  classification: string | null | undefined;
  catalog: readonly VerifiedVatCatalogRow[];
  onDate: string;
}): VatSuggestion {
  const classification = normalizeClubClassification(input.classification);
  const countryCode = normalizeCountryCode(input.countryCode);

  const suggestedTreatment: VatTreatment | null =
    classification === "amateur"
      ? "VAT_NOT_APPLICABLE"
      : classification === "professional"
        ? "VAT_APPLICABLE"
        : null;

  const verified = input.catalog.find((row) => {
    if (!countryCode || row.countryCode !== countryCode) return false;
    if (row.validityStatus !== "verified") return false;
    if (row.effectiveFrom > input.onDate) return false;
    if (row.effectiveTo && row.effectiveTo < input.onDate) return false;
    return true;
  });

  if (!verified) {
    return {
      countryCode,
      classification,
      suggestedTreatment,
      suggestedRateBps: null,
      verified: false,
      message: VAT_CONFIRMATION_REQUIRED,
      sourceReference: null,
      lastVerifiedOn: null,
    };
  }

  return {
    countryCode,
    classification,
    suggestedTreatment,
    suggestedRateBps: verified.suggestedRateBps,
    verified: true,
    message:
      "Verified country suggestion available. Confirm the club VAT configuration before billing.",
    sourceReference: verified.sourceReference,
    lastVerifiedOn: verified.lastVerifiedOn,
  };
}

export function validateVatRateBps(rateBps: number): number {
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10_000) {
    throw new Error("VAT rate must be a non-negative percentage up to 100.");
  }
  return rateBps;
}

export function parseVatRateToBps(raw: string): number {
  return validateVatRateBps(parsePercentToBps(raw));
}

export function vatRateDiffersFromSuggestion(
  enteredBps: number,
  suggestedBps: number | null
): boolean {
  return suggestedBps !== null && enteredBps !== suggestedBps;
}

export function assertConfirmedVatForCharge(
  config: ClubVatConfiguration | null,
  suggestion: VatSuggestion
): ClubVatConfiguration {
  if (!config || !config.confirmed) {
    throw new Error(VAT_CONFIRMATION_REQUIRED);
  }
  if (
    config.treatment === "VAT_APPLICABLE" &&
    !suggestion.verified &&
    config.rateBps > 0
  ) {
    // Club-confirmed custom rates are allowed after explicit confirmation.
    // Unconfirmed suggested rates are not.
  }
  if (config.treatment === "VAT_APPLICABLE" && config.rateBps < 0) {
    throw new Error("VAT applicable charges require a confirmed rate.");
  }
  return config;
}

export function calculateVat(input: {
  amountMinor: number;
  treatment: VatTreatment;
  rateBps: number;
  priceIncludesVat: boolean;
}): VatCalculation {
  const amount = assertMinorUnits(input.amountMinor, "Charge amount");
  if (amount < 0) {
    throw new Error("Charge amount cannot be negative.");
  }

  const rateBps = validateVatRateBps(input.rateBps);

  if (input.treatment === "VAT_EXEMPT" || input.treatment === "VAT_NOT_APPLICABLE") {
    return {
      treatment: input.treatment,
      rateBps: 0,
      priceIncludesVat: input.priceIncludesVat,
      taxableBaseMinor: amount,
      vatAmountMinor: 0,
      grossAmountMinor: amount,
    };
  }

  if (input.treatment === "ZERO_RATED") {
    return {
      treatment: "ZERO_RATED",
      rateBps: 0,
      priceIncludesVat: input.priceIncludesVat,
      taxableBaseMinor: amount,
      vatAmountMinor: 0,
      grossAmountMinor: amount,
    };
  }

  if (input.priceIncludesVat) {
    const taxableBaseMinor = divideRoundHalfAwayFromZero(
      amount * 10_000,
      10_000 + rateBps
    );
    const vatAmountMinor = amount - taxableBaseMinor;
    return {
      treatment: "VAT_APPLICABLE",
      rateBps,
      priceIncludesVat: true,
      taxableBaseMinor,
      vatAmountMinor,
      grossAmountMinor: amount,
    };
  }

  const vatAmountMinor = divideRoundHalfAwayFromZero(amount * rateBps, 10_000);
  return {
    treatment: "VAT_APPLICABLE",
    rateBps,
    priceIncludesVat: false,
    taxableBaseMinor: amount,
    vatAmountMinor,
    grossAmountMinor: amount + vatAmountMinor,
  };
}

export function canGenerateTaxInclusiveCharge(input: {
  confirmed: boolean;
  treatment: VatTreatment;
  suggestionVerified: boolean;
  usingSuggestedRate: boolean;
}): boolean {
  if (!input.confirmed) return false;
  if (
    input.treatment === "VAT_APPLICABLE" &&
    input.usingSuggestedRate &&
    !input.suggestionVerified
  ) {
    return false;
  }
  return true;
}
