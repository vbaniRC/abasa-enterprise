import {
  assertCurrencyCode,
  currencyMinorScale,
  minorToDecimalString,
  parseDecimalToMinor,
  parsePercentToBps,
} from "@/app/dashboard/payments/_lib/money";
import { applyMembershipDiscount } from "@/app/dashboard/payments/_lib/pricing";
import {
  calculateVat,
  isVatTreatment,
  parseVatRateToBps,
  type VatCalculation,
  type VatTreatment,
} from "@/app/dashboard/payments/_lib/vat";

export const VAT_CALCULATOR_DEFAULTS = {
  fee: "100.00",
  treatment: "VAT_APPLICABLE" as VatTreatment,
  rate: "25.00",
  priceIncludesVat: false,
  discountKind: "none" as const,
  discountValue: "",
};

export function defaultVatCalculatorFee(currency: string): string {
  try {
    const code = assertCurrencyCode(currency);
    const scale = currencyMinorScale(code);
    return minorToDecimalString(100 * 10 ** scale, code);
  } catch {
    return VAT_CALCULATOR_DEFAULTS.fee;
  }
}

export const VAT_CALCULATOR_DISCOUNT_KINDS = [
  "none",
  "fixed_discount",
  "percent_discount",
] as const;

export type VatCalculatorDiscountKind =
  (typeof VAT_CALCULATOR_DISCOUNT_KINDS)[number];

export type VatCalculatorErrorCode =
  | "invalid_fee"
  | "negative_fee"
  | "invalid_rate"
  | "invalid_treatment"
  | "invalid_discount"
  | "negative_discount"
  | "invalid_currency";

export type VatCalculatorInput = {
  fee: string;
  currency: string;
  treatment: string;
  rate: string;
  priceIncludesVat: boolean;
  discountKind: VatCalculatorDiscountKind;
  discountValue: string;
};

export type VatCalculatorScenario = {
  netMinor: number;
  vatMinor: number;
  grossMinor: number;
  rateBps: number;
};

export type VatCalculatorSuccess = {
  ok: true;
  currency: string;
  enteredFeeMinor: number;
  discountMinor: number;
  amountAfterDiscountMinor: number;
  treatment: VatTreatment;
  rateBps: number;
  priceIncludesVat: boolean;
  selected: VatCalculatorScenario;
  exclusive: VatCalculatorScenario;
  inclusive: VatCalculatorScenario;
  comparisonChangesAmounts: boolean;
};

export type VatCalculatorFailure = {
  ok: false;
  errors: VatCalculatorErrorCode[];
};

export type VatCalculatorResult = VatCalculatorSuccess | VatCalculatorFailure;

function scenarioFromVat(vat: VatCalculation): VatCalculatorScenario {
  return {
    netMinor: vat.taxableBaseMinor,
    vatMinor: vat.vatAmountMinor,
    grossMinor: vat.grossAmountMinor,
    rateBps: vat.rateBps,
  };
}

function parseNonNegativeAmount(
  raw: string,
  currency: string,
  invalid: VatCalculatorErrorCode,
  negative: VatCalculatorErrorCode
): { ok: true; minor: number } | { ok: false; error: VatCalculatorErrorCode } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: invalid };
  if (trimmed.startsWith("-")) return { ok: false, error: negative };
  try {
    const minor = parseDecimalToMinor(trimmed, currency);
    if (minor < 0) return { ok: false, error: negative };
    return { ok: true, minor };
  } catch {
    return { ok: false, error: invalid };
  }
}

export function simulateVatCalculator(
  input: VatCalculatorInput
): VatCalculatorResult {
  const errors: VatCalculatorErrorCode[] = [];

  let currency = "EUR";
  try {
    currency = assertCurrencyCode(input.currency);
  } catch {
    errors.push("invalid_currency");
  }

  if (!isVatTreatment(input.treatment)) {
    errors.push("invalid_treatment");
  }

  const fee = parseNonNegativeAmount(
    input.fee,
    currency,
    "invalid_fee",
    "negative_fee"
  );
  if (fee.ok === false) errors.push(fee.error);

  let rateBps = 0;
  if (input.treatment === "VAT_APPLICABLE") {
    try {
      rateBps = parseVatRateToBps(input.rate.trim() || "0");
    } catch {
      errors.push("invalid_rate");
    }
  }

  let discount:
    | {
        kind: "percent_discount" | "fixed_discount";
        amountMinor: number | null;
        percentBps: number | null;
      }
    | null = null;

  if (input.discountKind === "fixed_discount") {
    const parsed = parseNonNegativeAmount(
      input.discountValue,
      currency,
      "invalid_discount",
      "negative_discount"
    );
    if (parsed.ok === false) errors.push(parsed.error);
    else {
      discount = {
        kind: "fixed_discount",
        amountMinor: parsed.minor,
        percentBps: null,
      };
    }
  } else if (input.discountKind === "percent_discount") {
    const trimmed = input.discountValue.trim();
    if (trimmed.startsWith("-")) {
      errors.push("negative_discount");
    } else {
      try {
        discount = {
          kind: "percent_discount",
          amountMinor: null,
          percentBps: parsePercentToBps(trimmed || "0"),
        };
      } catch {
        errors.push("invalid_discount");
      }
    }
  } else if (input.discountKind !== "none") {
    errors.push("invalid_discount");
  }

  if (errors.length > 0 || !fee.ok || !isVatTreatment(input.treatment)) {
    return { ok: false, errors: Array.from(new Set(errors)) };
  }

  const discounted = applyMembershipDiscount(fee.minor, discount);
  const treatment = input.treatment;
  const selectedVat = calculateVat({
    amountMinor: discounted.amountAfterDiscountMinor,
    treatment,
    rateBps,
    priceIncludesVat: input.priceIncludesVat,
  });
  const exclusiveVat = calculateVat({
    amountMinor: discounted.amountAfterDiscountMinor,
    treatment,
    rateBps,
    priceIncludesVat: false,
  });
  const inclusiveVat = calculateVat({
    amountMinor: discounted.amountAfterDiscountMinor,
    treatment,
    rateBps,
    priceIncludesVat: true,
  });

  return {
    ok: true,
    currency,
    enteredFeeMinor: fee.minor,
    discountMinor: discounted.discountMinor,
    amountAfterDiscountMinor: discounted.amountAfterDiscountMinor,
    treatment,
    rateBps: selectedVat.rateBps,
    priceIncludesVat: input.priceIncludesVat,
    selected: scenarioFromVat(selectedVat),
    exclusive: scenarioFromVat(exclusiveVat),
    inclusive: scenarioFromVat(inclusiveVat),
    comparisonChangesAmounts:
      exclusiveVat.grossAmountMinor !== inclusiveVat.grossAmountMinor ||
      exclusiveVat.taxableBaseMinor !== inclusiveVat.taxableBaseMinor ||
      exclusiveVat.vatAmountMinor !== inclusiveVat.vatAmountMinor,
  };
}
