/**
 * UTF-8 CSV parser for Members Import 1.0.
 * Detects comma vs semicolon delimiters; preserves Croatian diacritics.
 *
 * Run tests: npx --yes tsx app/dashboard/members/import/_lib/parse.test.ts
 */

import { boundImportHeaders } from "./import-bounds";
import type { ParsedImportCell, ParsedImportSheet } from "./types";

export type CsvDelimiter = "," | ";";

/**
 * Detect delimiter from the header line.
 * Prefers the character that yields more columns when both appear.
 */
export function detectCsvDelimiter(sample: string): CsvDelimiter {
  const firstLine = sample.split(/\r?\n/).find((l) => l.trim().length > 0) ?? "";
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i]!;
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i++;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    if (ch === ",") commas++;
    if (ch === ";") semis++;
  }
  if (semis > commas) return ";";
  return ",";
}

/**
 * Split CSV text into logical records, respecting quoted newlines.
 * Quotes only open a field at a field boundary (start of record / after delimiter).
 * A bare `"` mid-field is treated as literal data and does not merge later rows.
 */
export function splitCsvRecords(
  text: string,
  delimiter: CsvDelimiter = ","
): string[] {
  const records: string[] = [];
  let cur = "";
  let inQuotes = false;
  let atFieldStart = true;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;

    if (ch === '"') {
      if (inQuotes) {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
          atFieldStart = false;
          continue;
        }
        cur += ch;
        inQuotes = false;
        atFieldStart = false;
        continue;
      }
      if (atFieldStart) {
        cur += ch;
        inQuotes = true;
        atFieldStart = false;
        continue;
      }
      // Literal quote inside an unquoted field.
      cur += ch;
      continue;
    }

    if (!inQuotes && (ch === "\n" || ch === "\r")) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      records.push(cur);
      cur = "";
      atFieldStart = true;
      continue;
    }

    if (!inQuotes && ch === delimiter) {
      cur += ch;
      atFieldStart = true;
      continue;
    }

    cur += ch;
    atFieldStart = false;
  }

  if (cur.length > 0 || text.length > 0) {
    records.push(cur);
  }

  return records;
}

function parseCsvLine(line: string, delimiter: CsvDelimiter): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  let atFieldStart = true;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes) {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
          atFieldStart = false;
          continue;
        }
        inQuotes = false;
        atFieldStart = false;
        continue;
      }
      if (atFieldStart) {
        inQuotes = true;
        atFieldStart = false;
        continue;
      }
      // Literal quote inside an unquoted field.
      cur += ch;
      continue;
    }
    if (!inQuotes && ch === delimiter) {
      out.push(cur);
      cur = "";
      atFieldStart = true;
      continue;
    }
    cur += ch;
    atFieldStart = false;
  }
  out.push(cur);
  return out;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export type ParseCsvOptions = {
  maxRows?: number;
};

/**
 * Parse a UTF-8 CSV buffer into a ParsedImportSheet.
 * OIB / Šifra remain strings (never coerced to Number).
 */
export function parseCsvBuffer(
  buffer: Buffer | Uint8Array,
  options: ParseCsvOptions = {}
): ParsedImportSheet {
  const maxRows = options.maxRows ?? 2000;
  const text = stripBom(new TextDecoder("utf-8").decode(buffer));
  const delimiter = detectCsvDelimiter(text);
  const rawLines = splitCsvRecords(text, delimiter);

  // Find header without shifting so 1-based source indexes stay aligned with
  // the original file (blank lines before/inside the sheet are skipped).
  let headerIndex = -1;
  for (let i = 0; i < rawLines.length; i++) {
    if (rawLines[i]!.trim() !== "") {
      headerIndex = i;
      break;
    }
  }

  if (headerIndex < 0) {
    throw new Error("CSV file is empty.");
  }

  const positional = parseCsvLine(rawLines[headerIndex]!, delimiter);
  const bounded = boundImportHeaders(positional);
  const headers = bounded.headers;
  if (headers.length === 0) {
    throw new Error("CSV has no header columns.");
  }

  const warnings = [...bounded.warnings];
  const rows: Record<string, ParsedImportCell>[] = [];
  const sourceRowNumbers: number[] = [];

  for (let i = headerIndex + 1; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    if (!line.trim()) continue;
    if (rows.length >= maxRows) {
      warnings.push(
        `Row limit of ${maxRows} exceeded; remaining rows were skipped.`
      );
      break;
    }
    const cells = parseCsvLine(line, delimiter);
    const row: Record<string, ParsedImportCell> = {};
    for (let c = 0; c < positional.length; c++) {
      if (!bounded.kept[c]) continue;
      const header = positional[c]!.trim();
      if (!header) continue;
      // Always string — never Number() for OIB/Šifra or any column.
      row[header] = cells[c] != null ? String(cells[c]) : "";
    }
    rows.push(row);
    sourceRowNumbers.push(i + 1);
  }

  if (rows.length === 0) {
    throw new Error("CSV has headers but no data rows.");
  }

  if (delimiter === ";") {
    warnings.push("Detected semicolon (;) CSV delimiter.");
  }

  return {
    sheetName: "csv",
    headers,
    rows,
    sourceRowNumbers,
    rowCount: rows.length,
    format: "csv",
    warnings,
  };
}
