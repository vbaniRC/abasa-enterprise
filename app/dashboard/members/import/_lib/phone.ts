/**
 * Croatian phone normalisation for import preview.
 * Normalise only when the number is unambiguously HR mobile/landline;
 * always retain the original string for display and persistence decisions.
 */

export type PhoneValidation = {
  original: string | null;
  /** E.164-ish +385… form when unambiguous; otherwise null (keep original). */
  normalized: string | null;
  unambiguous: boolean;
  empty: boolean;
};

const HR_MOBILE_PREFIXES = new Set([
  "91",
  "92",
  "95",
  "97",
  "98",
  "99",
]);

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Attempt to normalise HR numbers:
 * - 091 / 098 / 09x with spaces or separators
 * - +385…
 * - 00385…
 * Leaves ambiguous / foreign / incomplete values alone (normalized = null).
 */
export function validatePhone(raw: string | null | undefined): PhoneValidation {
  if (raw == null) {
    return {
      original: null,
      normalized: null,
      unambiguous: false,
      empty: true,
    };
  }

  const original = String(raw).trim();
  if (original.length === 0) {
    return {
      original: null,
      normalized: null,
      unambiguous: false,
      empty: true,
    };
  }

  const compacted = original.replace(/[\s/.()-]/g, "");
  let national: string | null = null;

  if (/^\+385\d{8,9}$/.test(compacted)) {
    national = compacted.slice(4);
  } else if (/^00385\d{8,9}$/.test(compacted)) {
    national = compacted.slice(5);
  } else if (/^385\d{8,9}$/.test(compacted) && compacted.length >= 11) {
    national = compacted.slice(3);
  } else if (/^0\d{8,9}$/.test(compacted)) {
    national = compacted.slice(1);
  } else {
    // Digits-only fallback for spaced domestic forms already stripped above.
    const digits = digitsOnly(original);
    if (/^0\d{8,9}$/.test(digits)) {
      national = digits.slice(1);
    } else if (/^385\d{8,9}$/.test(digits)) {
      national = digits.slice(3);
    } else {
      return {
        original,
        normalized: null,
        unambiguous: false,
        empty: false,
      };
    }
  }

  if (!national || national.length < 8 || national.length > 9) {
    return {
      original,
      normalized: null,
      unambiguous: false,
      empty: false,
    };
  }

  const prefix2 = national.slice(0, 2);
  const isMobile = HR_MOBILE_PREFIXES.has(prefix2);
  const isZagrebLandline = national.startsWith("1") && national.length === 8;
  const isOtherLandline =
    /^[2-7]/.test(national) &&
    (national.length === 8 || national.length === 9);

  if (!isMobile && !isZagrebLandline && !isOtherLandline) {
    return {
      original,
      normalized: null,
      unambiguous: false,
      empty: false,
    };
  }

  return {
    original,
    normalized: `+385${national}`,
    unambiguous: true,
    empty: false,
  };
}
