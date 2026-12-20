/**
 * Members Import 1.0 — XLSX (exceljs) + CSV entry point.
 *
 * Limits (documented):
 * - IMPORT_MAX_FILE_BYTES = 2 MiB
 * - IMPORT_MAX_ROWS = 2000
 * - IMPORT_MAX_COLUMNS = 64
 * - IMPORT_MAX_HEADER_LENGTH = 80
 *
 * Formulas are never evaluated; only cached/result text values are used.
 * OIB / Šifra are preserved as text (never Number()).
 *
 * Run tests: npx --yes tsx app/dashboard/members/import/_lib/parse.test.ts
 */

import ExcelJS from "exceljs";

import { boundImportHeaders } from "./import-bounds";
import { parseCsvBuffer } from "./parse-csv";
import type { ParsedImportCell, ParsedImportSheet } from "./types";

/** Maximum upload size: 2 MiB. */
export const IMPORT_MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Maximum data rows accepted from a sheet/CSV (excluding header). */
export const IMPORT_MAX_ROWS = 2000;

const ALLOWED_EXTENSIONS = new Set([".xlsx", ".csv"]);

const ALLOWED_MIME_HINTS = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "application/csv",
  "text/plain",
];

function extensionOf(filename: string): string {
  const lower = filename.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  return dot >= 0 ? lower.slice(dot) : "";
}

function assertAllowedFile(filename: string, byteLength: number): "xlsx" | "csv" {
  if (byteLength <= 0) {
    throw new Error("File is empty.");
  }
  if (byteLength > IMPORT_MAX_FILE_BYTES) {
    throw new Error(
      `File exceeds maximum size of ${IMPORT_MAX_FILE_BYTES} bytes (2 MiB).`
    );
  }
  const ext = extensionOf(filename);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file type "${ext || "(none)"}". Allowed: .xlsx, .csv.`
    );
  }
  return ext === ".csv" ? "csv" : "xlsx";
}

/**
 * Parse an import date value to ISO YYYY-MM-DD.
 * Accepts:
 * - already ISO `YYYY-MM-DD`
 * - Croatian `DD.MM.YYYY`
 * - Excel serial day numbers (number or numeric string)
 *
 * Uses UTC date-only / noon math to avoid local TZ day shifts.
 */
export function parseImportDate(value: unknown): string | null {
  if (value == null) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return formatUtcYmd(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return excelSerialToIso(value);
  }

  const raw = String(value).trim();
  if (!raw) return null;

  // ISO date-only
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (!isValidYmd(y, m, d)) return null;
    return formatUtcYmd(y, m, d);
  }

  // DD.MM.YYYY / DD/MM/YYYY / DD-MM-YYYY (Croatian and common text exports)
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (!isValidYmd(y, m, d)) return null;
    return formatUtcYmd(y, m, d);
  }

  // YYYY/MM/DD or YYYY.MM.DD (text exports)
  const ymdAlt = /^(\d{4})[./](\d{1,2})[./](\d{1,2})$/.exec(raw);
  if (ymdAlt) {
    const y = Number(ymdAlt[1]);
    const m = Number(ymdAlt[2]);
    const d = Number(ymdAlt[3]);
    if (!isValidYmd(y, m, d)) return null;
    return formatUtcYmd(y, m, d);
  }

  // Numeric string that looks like an Excel serial (not a leading-zero OIB)
  if (/^\d+(\.\d+)?$/.test(raw) && !raw.startsWith("0")) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 20000 && n < 100000) {
      return excelSerialToIso(n);
    }
  }

  return null;
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1000 || y > 9999) return false;
  // Construct at UTC noon to validate calendar date without TZ shift.
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function formatUtcYmd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Excel serial date → ISO YYYY-MM-DD using the 1899-12-30 epoch (Excel's
 * Lotus leap-year bug compatible epoch used by exceljs/SheetJS).
 * Result is computed in UTC so local TZ never shifts the calendar day.
 */
function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial)) return null;
  // Excel stores dates as days since 1899-12-30.
  const whole = Math.floor(serial);
  if (whole < 1) return null;
  const utcMs = Date.UTC(1899, 11, 30, 12, 0, 0) + whole * 86400000;
  const dt = new Date(utcMs);
  return formatUtcYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Convert a raw exceljs value (or formula cached result) to display text.
 * Dates → ISO YYYY-MM-DD. Never evaluates formulas.
 */
function valueToString(
  value: unknown,
  opts: { numFmt?: string; treatNumberAsDate?: boolean } = {}
): ParsedImportCell {
  if (value == null || value === "") return "";

  if (value instanceof Date) {
    return (
      parseImportDate(value) ??
      formatUtcYmd(
        value.getUTCFullYear(),
        value.getUTCMonth() + 1,
        value.getUTCDate()
      )
    );
  }

  if (typeof value === "number") {
    const numFmt = (opts.numFmt ?? "").toLowerCase();
    const looksLikeDate =
      opts.treatNumberAsDate || /[yd]|m\/|\/d|dd|mm|yy/.test(numFmt);
    if (looksLikeDate) {
      const iso = parseImportDate(value);
      if (iso) return iso;
    }
    if (Number.isInteger(value)) return String(value);
    return String(value);
  }

  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";

  if (typeof value === "object") {
    const v = value as {
      text?: string;
      richText?: Array<{ text?: string }>;
      result?: unknown;
      formula?: string;
      sharedFormula?: string;
      hyperlink?: string;
    };
    // Formula object without going through Cell.type — use cached result only.
    if ("formula" in v || "sharedFormula" in v) {
      return valueToString(v.result, opts);
    }
    if (Array.isArray(v.richText)) {
      return v.richText.map((p) => p.text ?? "").join("");
    }
    if (typeof v.text === "string") return v.text;
    if (v.result != null) return valueToString(v.result, opts);
    return "";
  }

  return String(value);
}

/**
 * Convert an exceljs cell to a display string without evaluating formulas.
 * Prefer cached result text / typed values; dates → ISO YYYY-MM-DD.
 */
function cellToString(cell: ExcelJS.Cell): ParsedImportCell {
  if (cell.type === ExcelJS.ValueType.Formula) {
    const formula = cell.value as ExcelJS.CellFormulaValue | ExcelJS.CellSharedFormulaValue;
    return valueToString(formula?.result, {
      numFmt: cell.numFmt,
      treatNumberAsDate: false,
    });
  }

  return valueToString(cell.value, {
    numFmt: cell.numFmt,
    treatNumberAsDate: cell.type === ExcelJS.ValueType.Date,
  });
}

async function parseXlsxBuffer(
  buffer: Buffer | Uint8Array
): Promise<ParsedImportSheet> {
  const workbook = new ExcelJS.Workbook();
  // Use a plain Uint8Array so this path works in the browser wizard without
  // Node's Buffer global. exceljs accepts ArrayBuffer-like input at runtime.
  const bytes =
    buffer instanceof Uint8Array
      ? buffer
      : new Uint8Array(buffer as ArrayBuffer);
  const ab = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- exceljs typings require Buffer
  await workbook.xlsx.load(ab as any);

  const sheet = workbook.worksheets.find((ws) => {
    // Skip completely empty sheets.
    return ws && ws.rowCount > 0;
  });

  if (!sheet) {
    throw new Error("Workbook has no usable sheets.");
  }

  const headerRow = sheet.getRow(1);
  const positional: string[] = [];
  const colCount = Math.max(sheet.columnCount, headerRow.cellCount);

  for (let c = 1; c <= colCount; c++) {
    positional.push(cellToString(headerRow.getCell(c)).trim());
  }

  while (positional.length > 0 && positional[positional.length - 1] === "") {
    positional.pop();
  }

  const bounded = boundImportHeaders(positional);
  const headers = bounded.headers;
  const warnings = bounded.warnings;

  if (headers.length === 0) {
    throw new Error(`Sheet "${sheet.name}" has no header columns.`);
  }

  const rows: Record<string, ParsedImportCell>[] = [];
  const sourceRowNumbers: number[] = [];

  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return; // header
    if (rows.length >= IMPORT_MAX_ROWS) {
      return;
    }

    const record: Record<string, ParsedImportCell> = {};
    let any = false;
    for (let c = 0; c < positional.length; c++) {
      if (!bounded.kept[c]) continue;
      const header = positional[c]!.trim();
      if (!header) continue;
      const cell = row.getCell(c + 1);
      let text = cellToString(cell);
      // Prefer exceljs display text for OIB/Šifra so leading zeros survive
      // even when the cell was stored as a number in a poorly typed workbook.
      if (
        (header === "OIB" || header === "Šifra") &&
        typeof cell.text === "string" &&
        cell.text !== ""
      ) {
        text = cell.text;
      }
      record[header] = text;
      if (text.trim()) any = true;
    }
    if (any) {
      rows.push(record);
      // exceljs rowNumber is the real 1-based worksheet row (blanks skipped).
      sourceRowNumbers.push(rowNumber);
    }
  });

  if (rows.length === 0) {
    throw new Error(`Sheet "${sheet.name}" is empty (no data rows).`);
  }

  if (sheet.rowCount - 1 > IMPORT_MAX_ROWS) {
    warnings.push(
      `Row limit of ${IMPORT_MAX_ROWS} exceeded; remaining rows were skipped.`
    );
  }

  // Reject clearly formula-only evaluation: we never call worksheet calculate.
  return {
    sheetName: sheet.name,
    headers,
    rows,
    sourceRowNumbers,
    rowCount: rows.length,
    format: "xlsx",
    warnings,
  };
}

/**
 * Parse an uploaded members import file (XLSX or UTF-8 CSV).
 */
export async function parseImportFile(
  input: Buffer | Uint8Array,
  filename: string
): Promise<ParsedImportSheet> {
  const byteLength = input.byteLength ?? (input as Buffer).length;
  const format = assertAllowedFile(filename, byteLength);

  if (format === "csv") {
    return parseCsvBuffer(input, { maxRows: IMPORT_MAX_ROWS });
  }
  return parseXlsxBuffer(input);
}

/** Optional MIME hint check for callers that have Content-Type. */
export function isAllowedImportMime(mime: string | null | undefined): boolean {
  if (!mime) return true; // extension check is authoritative when MIME missing
  const base = mime.split(";")[0]!.trim().toLowerCase();
  return ALLOWED_MIME_HINTS.includes(base);
}
