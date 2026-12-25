/**
 * Decimal-safe money helpers. Authoritative amounts are integer minor units.
 * Display formatting may use Intl; calculations must not use binary floats.
 */

export const DEFAULT_MINOR_SCALE = 2;

const ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

const THREE_DECIMAL_CURRENCIES = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);

export function currencyMinorScale(currency: string): number {
  const code = currency.trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return DEFAULT_MINOR_SCALE;
}

export function assertCurrencyCode(currency: string): string {
  const code = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new Error("Currency must be a 3-letter ISO code.");
  }
  return code;
}

export function assertMinorUnits(value: number, label = "Amount"): number {
  if (!Number.isInteger(value)) {
    throw new Error(`${label} must be an integer minor-unit amount.`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} is outside the safe integer range.`);
  }
  return value;
}

/** Half away from zero. numerator/denominator must be integers. */
export function divideRoundHalfAwayFromZero(
  numerator: number,
  denominator: number
): number {
  assertMinorUnits(numerator, "Numerator");
  if (!Number.isInteger(denominator) || denominator === 0) {
    throw new Error("Denominator must be a non-zero integer.");
  }

  const sign = numerator < 0 !== denominator < 0 ? -1 : 1;
  const absNum = Math.abs(numerator);
  const absDen = Math.abs(denominator);
  const quotient = Math.trunc(absNum / absDen);
  const remainder = absNum % absDen;
  const rounded = remainder * 2 >= absDen ? quotient + 1 : quotient;
  return sign * rounded;
}

export function parseDecimalToMinor(
  raw: string,
  currency: string
): number {
  const code = assertCurrencyCode(currency);
  const scale = currencyMinorScale(code);
  const trimmed = raw.trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error("Enter a valid decimal amount.");
  }

  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart, fractionPart = ""] = unsigned.split(".");
  if (fractionPart.length > scale) {
    throw new Error(`Amount has more than ${scale} decimal places for ${code}.`);
  }

  const padded = fractionPart.padEnd(scale, "0");
  const minor = Number(wholePart) * 10 ** scale + Number(padded || "0");
  assertMinorUnits(minor);
  return negative ? -minor : minor;
}

export function minorToDecimalString(minor: number, currency: string): string {
  const amount = assertMinorUnits(minor);
  const scale = currencyMinorScale(currency);
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  if (scale === 0) {
    return `${sign}${abs}`;
  }
  const factor = 10 ** scale;
  const whole = Math.trunc(abs / factor);
  const fraction = String(abs % factor).padStart(scale, "0");
  return `${sign}${whole}.${fraction}`;
}

function displayLocale(locale: string): string {
  try {
    Intl.NumberFormat(locale);
    return locale;
  } catch {
    return "en";
  }
}

export function formatMoney(
  minor: number,
  currency: string,
  locale = "en"
): string {
  const code = assertCurrencyCode(currency);
  const decimal = minorToDecimalString(minor, code);
  const asNumber = Number(decimal);
  return new Intl.NumberFormat(displayLocale(locale), {
    style: "currency",
    currency: code,
  }).format(asNumber);
}

export function addMinor(left: number, right: number): number {
  return assertMinorUnits(assertMinorUnits(left) + assertMinorUnits(right));
}

export function subtractMinor(left: number, right: number): number {
  return assertMinorUnits(assertMinorUnits(left) - assertMinorUnits(right));
}

export function percentOfMinor(amountMinor: number, percentBps: number): number {
  assertMinorUnits(amountMinor);
  if (!Number.isInteger(percentBps) || percentBps < 0) {
    throw new Error("Percentage must be a non-negative integer in basis points.");
  }
  return divideRoundHalfAwayFromZero(amountMinor * percentBps, 10_000);
}

export function parsePercentToBps(raw: string): number {
  const trimmed = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error("Enter a valid non-negative percentage with up to 2 decimals.");
  }
  const [whole, fraction = ""] = trimmed.split(".");
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new Error("Percentage must be between 0 and 100.");
  }
  return bps;
}

export function bpsToPercentString(bps: number): string {
  if (!Number.isInteger(bps) || bps < 0) {
    throw new Error("Basis points must be a non-negative integer.");
  }
  const whole = Math.trunc(bps / 100);
  const fraction = String(bps % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}
