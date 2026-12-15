/**
 * Croatian OIB (Osobni identifikacijski broj) as text.
 * Members table has no OIB column — values are preview-only / schemaUnsupported.
 *
 * Length rule mirrors club-update optionalOib: exactly 11 digits when present.
 * Checksum: ISO 7064 MOD 11,10 (Croatian OIB control digit).
 */

export type OibValidation = {
  /** Digits-only form when the value is non-empty; null when empty/absent. */
  normalized: string | null;
  /** True when empty (allowed for foreign members). */
  empty: boolean;
  /** True when non-empty and exactly 11 digits. */
  formatValid: boolean;
  /** True when formatValid and control digit matches. */
  checksumValid: boolean;
};

/**
 * ISO 7064 MOD 11,10 control-digit check used by Croatian OIB.
 */
export function oibChecksumValid(digits11: string): boolean {
  if (!/^\d{11}$/.test(digits11)) {
    return false;
  }

  let a = 10;
  for (let i = 0; i < 10; i += 1) {
    a = (a + Number(digits11[i])) % 10;
    if (a === 0) {
      a = 10;
    }
    a = (a * 2) % 11;
  }

  let control = 11 - a;
  if (control === 10) {
    control = 0;
  }

  return control === Number(digits11[10]);
}

/** Strip spaces/dashes; keep digits only for validation. */
export function normalizeOibInput(raw: string | null | undefined): string | null {
  if (raw == null) {
    return null;
  }

  const trimmed = String(raw).trim();
  if (trimmed.length === 0) {
    return null;
  }

  const digits = trimmed.replace(/[\s.-]/g, "");
  return digits.length > 0 ? digits : null;
}

export function validateOib(raw: string | null | undefined): OibValidation {
  const normalized = normalizeOibInput(raw);

  if (normalized == null) {
    return {
      normalized: null,
      empty: true,
      formatValid: false,
      checksumValid: false,
    };
  }

  const formatValid = /^\d{11}$/.test(normalized);
  const checksumValid = formatValid && oibChecksumValid(normalized);

  return {
    normalized,
    empty: false,
    formatValid,
    checksumValid,
  };
}
