/**
 * Date-of-birth validation for Members Import 1.0.
 * Never invents today's date for empty cells.
 */

export type DobValidation = {
  /** ISO YYYY-MM-DD when a calendar date was parsed successfully. */
  iso: string | null;
  empty: boolean;
  valid: boolean;
  future: boolean;
  impossible: boolean;
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toIso(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function isRealCalendarDate(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    return false;
  }
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function todayUtcIso(now: Date = new Date()): string {
  return toIso(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
}

type ParsedParts = { y: number; m: number; d: number } | null;

function parseDobParts(raw: string): ParsedParts {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  // ISO / Excel serial-friendly: YYYY-MM-DD or YYYY/MM/DD
  let m = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  }

  // HR common: DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  m = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    return { y: Number(m[3]), m: Number(m[2]), d: Number(m[1]) };
  }

  // Excel date serial as plain integer string (days since 1899-12-30)
  if (/^\d{5}$/.test(trimmed)) {
    const serial = Number(trimmed);
    const epoch = Date.UTC(1899, 11, 30);
    const dt = new Date(epoch + serial * 86400000);
    return {
      y: dt.getUTCFullYear(),
      m: dt.getUTCMonth() + 1,
      d: dt.getUTCDate(),
    };
  }

  return null;
}

/**
 * Validate a DOB cell. Empty → empty (no default). Future / impossible flagged.
 */
export function validateDob(
  raw: string | null | undefined,
  now: Date = new Date()
): DobValidation {
  if (raw == null || String(raw).trim().length === 0) {
    return {
      iso: null,
      empty: true,
      valid: false,
      future: false,
      impossible: false,
    };
  }

  const parts = parseDobParts(String(raw));
  if (!parts) {
    return {
      iso: null,
      empty: false,
      valid: false,
      future: false,
      impossible: true,
    };
  }

  if (!isRealCalendarDate(parts.y, parts.m, parts.d)) {
    return {
      iso: null,
      empty: false,
      valid: false,
      future: false,
      impossible: true,
    };
  }

  const iso = toIso(parts.y, parts.m, parts.d);
  const future = iso > todayUtcIso(now);

  return {
    iso,
    empty: false,
    valid: !future,
    future,
    impossible: false,
  };
}
