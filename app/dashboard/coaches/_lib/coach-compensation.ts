import {
  assertCurrencyCode,
  currencyMinorScale,
  minorToDecimalString,
  parseDecimalToMinor,
} from "@/app/dashboard/payments/_lib/money";

export const COMPENSATION_MODELS = [
  "fixed_monthly",
  "hourly",
  "per_training",
  "combined",
] as const;

export type CompensationModel = (typeof COMPENSATION_MODELS)[number];

export type CompensationAgreementStatus =
  | "active"
  | "scheduled"
  | "expired"
  | "voided"
  | "not_configured";

export type CompensationAgreementInput = {
  coachId: string;
  model: string;
  currency: string;
  monthlyAmount: string;
  hourlyRate: string;
  perTrainingRate: string;
  useMonthly: boolean;
  useHourly: boolean;
  usePerTraining: boolean;
  effectiveStart: string;
  effectiveEnd: string;
  adminNote: string;
};

export type ParsedCompensationAgreement = {
  coachId: string;
  model: CompensationModel;
  currency: string;
  monthlyAmountMinor: number | null;
  hourlyRateMinor: number | null;
  perTrainingRateMinor: number | null;
  effectiveStart: string;
  effectiveEnd: string | null;
  adminNote: string | null;
};

export function isCompensationModel(value: string): value is CompensationModel {
  return (COMPENSATION_MODELS as readonly string[]).includes(value);
}

export function agreementStatus(
  agreement: {
    effectiveStart: string;
    effectiveEnd: string | null;
    voidedAt: string | null;
  },
  today: string
): CompensationAgreementStatus {
  if (agreement.voidedAt) {
    return "voided";
  }
  if (agreement.effectiveStart > today) {
    return "scheduled";
  }
  if (agreement.effectiveEnd && agreement.effectiveEnd < today) {
    return "expired";
  }
  return "active";
}

export function coachCompensationStatus(
  agreements: Array<{
    effectiveStart: string;
    effectiveEnd: string | null;
    voidedAt: string | null;
  }>,
  today: string
): CompensationAgreementStatus {
  const live = agreements.filter((agreement) => !agreement.voidedAt);
  if (live.some((agreement) => agreementStatus(agreement, today) === "active")) {
    return "active";
  }
  if (live.some((agreement) => agreementStatus(agreement, today) === "scheduled")) {
    return "scheduled";
  }
  if (live.some((agreement) => agreementStatus(agreement, today) === "expired")) {
    return "expired";
  }
  return "not_configured";
}

function parsePositiveMinor(raw: string, currency: string, label: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${label} is required.`);
  }
  const minor = parseDecimalToMinor(trimmed, currency);
  if (minor <= 0) {
    throw new Error(`${label} must be greater than zero.`);
  }
  return minor;
}

export function parseCompensationAgreement(
  input: CompensationAgreementInput
): ParsedCompensationAgreement {
  if (!/^[0-9a-f-]{36}$/i.test(input.coachId)) {
    throw new Error("Select a coach.");
  }
  if (!isCompensationModel(input.model)) {
    throw new Error("Select a compensation model.");
  }

  const currency = assertCurrencyCode(input.currency);
  currencyMinorScale(currency);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveStart)) {
    throw new Error("Effective start date is required.");
  }
  const effectiveEnd = input.effectiveEnd.trim() || null;
  if (effectiveEnd && !/^\d{4}-\d{2}-\d{2}$/.test(effectiveEnd)) {
    throw new Error("Effective end date is invalid.");
  }
  if (effectiveEnd && effectiveEnd < input.effectiveStart) {
    throw new Error("Effective end date cannot be before the start date.");
  }

  const note = input.adminNote.trim();
  if (note.length > 500) {
    throw new Error("Administrative note is too long.");
  }

  let monthlyAmountMinor: number | null = null;
  let hourlyRateMinor: number | null = null;
  let perTrainingRateMinor: number | null = null;

  if (input.model === "fixed_monthly") {
    monthlyAmountMinor = parsePositiveMinor(
      input.monthlyAmount,
      currency,
      "Monthly amount"
    );
  } else if (input.model === "hourly") {
    hourlyRateMinor = parsePositiveMinor(input.hourlyRate, currency, "Hourly rate");
  } else if (input.model === "per_training") {
    perTrainingRateMinor = parsePositiveMinor(
      input.perTrainingRate,
      currency,
      "Per-training amount"
    );
  } else {
    const enabled = [input.useMonthly, input.useHourly, input.usePerTraining].filter(
      Boolean
    ).length;
    if (enabled < 2) {
      throw new Error("Combined compensation requires at least two components.");
    }
    if (input.useMonthly) {
      monthlyAmountMinor = parsePositiveMinor(
        input.monthlyAmount,
        currency,
        "Monthly amount"
      );
    }
    if (input.useHourly) {
      hourlyRateMinor = parsePositiveMinor(
        input.hourlyRate,
        currency,
        "Hourly rate"
      );
    }
    if (input.usePerTraining) {
      perTrainingRateMinor = parsePositiveMinor(
        input.perTrainingRate,
        currency,
        "Per-training amount"
      );
    }
  }

  return {
    coachId: input.coachId,
    model: input.model,
    currency,
    monthlyAmountMinor,
    hourlyRateMinor,
    perTrainingRateMinor,
    effectiveStart: input.effectiveStart,
    effectiveEnd,
    adminNote: note || null,
  };
}

export function modelLabel(model: string) {
  if (model === "fixed_monthly") return "Fixed monthly";
  if (model === "hourly") return "Hourly";
  if (model === "per_training") return "Per training";
  if (model === "combined") return "Combined";
  return model;
}

export function scheduledAgreements<T extends { status: string; effectiveStart: string }>(
  agreements: T[]
) {
  return agreements
    .filter((agreement) => agreement.status === "scheduled")
    .sort((left, right) => left.effectiveStart.localeCompare(right.effectiveStart));
}

export function nextScheduledAgreement<T extends { status: string; effectiveStart: string }>(
  agreements: T[]
) {
  return scheduledAgreements(agreements)[0] ?? null;
}

export function canEndAgreement(agreement: {
  status: string;
  effectiveEnd: string | null;
} | null) {
  return Boolean(agreement && agreement.status === "active" && agreement.effectiveEnd === null);
}

export function formatMinorAmount(minor: number | null, currency: string) {
  if (minor === null || !Number.isSafeInteger(minor)) {
    return "—";
  }
  try {
    return `${minorToDecimalString(minor, currency)} ${currency}`;
  } catch {
    return "—";
  }
}

export function formatAgreementRates(agreement: {
  model: string;
  currency: string;
  monthlyAmountMinor: number | null;
  hourlyRateMinor: number | null;
  perTrainingRateMinor: number | null;
}) {
  const parts: string[] = [];
  if (agreement.monthlyAmountMinor !== null) {
    parts.push(`${formatMinorAmount(agreement.monthlyAmountMinor, agreement.currency)} / month`);
  }
  if (agreement.hourlyRateMinor !== null) {
    parts.push(`${formatMinorAmount(agreement.hourlyRateMinor, agreement.currency)} / hour`);
  }
  if (agreement.perTrainingRateMinor !== null) {
    parts.push(
      `${formatMinorAmount(agreement.perTrainingRateMinor, agreement.currency)} / training`
    );
  }
  return parts.join(" + ") || "—";
}
