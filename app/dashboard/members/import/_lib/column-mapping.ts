/**
 * Column mapping helpers for Members Import 1.0.
 *
 * Run tests: npx --yes tsx app/dashboard/members/import/_lib/parse.test.ts
 */

import { splitCroatianFullName } from "./name-split";
import { parseImportDate } from "./parse";
import {
  DEFAULT_COLUMN_MAPPING,
  type ColumnMapping,
  type ImportTargetField,
  type MappedImportValues,
  type ParsedImportCell,
} from "./types";

/** Normalize header text for fuzzy matching (case/diacritic-insensitive-ish). */
function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    // đ/Đ do not decompose under NFD, so fold them before alias matching.
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

/** Known aliases → ImportTargetField (beyond exact DEFAULT_COLUMN_MAPPING headers). */
const HEADER_ALIASES: Array<{ match: string; field: ImportTargetField }> = [
  { match: "sifra", field: "external_code" },
  { match: "code", field: "external_code" },
  { match: "member code", field: "external_code" },
  // Surname-first combined column only ("Prezime i ime"). Do NOT alias
  // "Ime i prezime" here — that order is given-name-first and would swap names.
  { match: "prezime i ime", field: "last_name" },
  { match: "ime", field: "first_name" },
  { match: "prezime", field: "last_name" },
  { match: "ime i prezime roditelja", field: "parent_names_raw" },
  { match: "roditelj", field: "parent_names_raw" },
  { match: "parent", field: "parent_names_raw" },
  { match: "datum rodenja", field: "date_of_birth" },
  { match: "datum rodjenja", field: "date_of_birth" },
  { match: "date of birth", field: "date_of_birth" },
  { match: "dob", field: "date_of_birth" },
  { match: "spol", field: "gender" },
  { match: "gender", field: "gender" },
  { match: "oib", field: "oib" },
  { match: "telefon", field: "phone" },
  { match: "tel", field: "phone" },
  { match: "phone", field: "phone" },
  { match: "adresa", field: "address" },
  { match: "address", field: "address" },
  { match: "e-mail", field: "email" },
  { match: "email", field: "email" },
  { match: "mail", field: "email" },
];

/**
 * Suggest a ColumnMapping from sheet headers.
 * Prefers exact DEFAULT_COLUMN_MAPPING header matches, then aliases.
 * Remapping is allowed by callers overriding the returned mapping.
 */
export function suggestColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const headerByNorm = new Map<string, string>();
  for (const h of headers) {
    const n = normalizeHeader(h);
    if (n && !headerByNorm.has(n)) headerByNorm.set(n, h);
  }

  // Exact default header matches first.
  for (const [field, defaultHeader] of Object.entries(DEFAULT_COLUMN_MAPPING) as Array<
    [ImportTargetField, string | null | undefined]
  >) {
    if (!defaultHeader) continue;
    const found = headers.find((h) => h.trim() === defaultHeader);
    if (found) {
      mapping[field] = found;
      // first_name and last_name both map from the same "Prezime i ime" column.
      if (field === "last_name" && defaultHeader === "Prezime i ime") {
        mapping.first_name = found;
      }
    }
  }

  // Alias fill for fields still unset.
  for (const { match, field } of HEADER_ALIASES) {
    if (mapping[field]) continue;
    const original = headerByNorm.get(match);
    if (!original) continue;
    mapping[field] = original;
    if (field === "last_name" && !mapping.first_name) {
      // Only surname-first combined headers also feed first_name.
      const norm = normalizeHeader(original);
      if (norm === "prezime i ime" || norm.startsWith("prezime i ime ")) {
        mapping.first_name = original;
      }
    }
  }

  return mapping;
}

function cellOf(
  row: Record<string, ParsedImportCell>,
  header: string | null | undefined
): string | null {
  if (!header) return null;
  const raw = row[header];
  if (raw == null) return null;
  const t = String(raw).trim();
  return t === "" ? null : t;
}

/**
 * Apply a ColumnMapping to one parsed row.
 * Name splitting runs when first_name/last_name share the same source header
 * (Croatian "Prezime i ime") or when only last_name is mapped to a combined column.
 */
export function applyColumnMapping(
  row: Record<string, ParsedImportCell>,
  mapping: ColumnMapping
): MappedImportValues {
  // Combined Croatian "Prezime i ime" only when both targets share one header.
  const combinedNameHeader =
    mapping.last_name &&
    mapping.first_name &&
    mapping.last_name === mapping.first_name
      ? mapping.last_name
      : null;

  let first_name: string | null = null;
  let last_name: string | null = null;
  let nameParse: MappedImportValues["nameParse"] = null;

  if (combinedNameHeader) {
    const rawName = cellOf(row, combinedNameHeader) ?? "";
    nameParse = splitCroatianFullName(rawName);
    first_name = nameParse.firstName;
    last_name = nameParse.lastName;
  } else {
    first_name = cellOf(row, mapping.first_name);
    last_name = cellOf(row, mapping.last_name);
  }

  const dobRaw = cellOf(row, mapping.date_of_birth);
  // Keep unparseable non-empty DOB text so validateDob can flag it as error
  // instead of treating it as an empty cell.
  const date_of_birth =
    dobRaw == null ? null : parseImportDate(dobRaw) ?? dobRaw;

  return {
    external_code: cellOf(row, mapping.external_code),
    first_name,
    last_name,
    parent_names_raw: cellOf(row, mapping.parent_names_raw),
    date_of_birth,
    gender: cellOf(row, mapping.gender),
    oib: cellOf(row, mapping.oib),
    phone: cellOf(row, mapping.phone),
    address: cellOf(row, mapping.address),
    email: cellOf(row, mapping.email),
    nameParse,
  };
}

export { DEFAULT_COLUMN_MAPPING };
