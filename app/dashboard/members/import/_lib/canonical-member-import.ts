/**
 * Members Import 1.8 canonical payload.
 *
 * Precedence for every persisted field:
 * 1. The original source cell selected by the submitted column mapping.
 * 2. An explicit per-cell correction, which must name the row and field.
 * 3. Server-side normalization (blank to null, email disposition, dates).
 *
 * Client `mapped` values are not authoritative. A value that is neither in the
 * mapped source column nor in an explicit correction is cleared.
 */

import { applyColumnMapping } from "./column-mapping";
import { parseImportDate } from "./parse";
import type { ColumnMapping, ImportRow, MappedImportValues } from "./types";

export const CANONICAL_IMPORT_VERSION = 2 as const;

const CORRECTABLE_FIELDS = [
  "external_code",
  "first_name",
  "last_name",
  "parent_names_raw",
  "date_of_birth",
  "gender",
  "oib",
  "phone",
  "address",
  "email",
] as const satisfies readonly (keyof MappedImportValues)[];

const CORRECTABLE = new Set<string>(CORRECTABLE_FIELDS);
const CORRECTION_VALUE_LIMIT = 500;

export type ImportFieldCorrection = {
  rowNumber: number;
  field: (typeof CORRECTABLE_FIELDS)[number];
  value: string | null;
};

export type CanonicalMemberImport = {
  rows: ImportRow[];
  fingerprint: string;
};

function isCombinedSurnameFirstHeader(header: string): boolean {
  const norm = header
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
  return norm === "prezime i ime" || norm.startsWith("prezime i ime ");
}

export function sourceHeadersOf(rows: readonly ImportRow[]): string[] {
  const headers: string[] = [];
  for (const row of rows) {
    for (const header of Object.keys(row.source)) {
      if (header.trim().length > 0 && !headers.includes(header)) headers.push(header);
    }
  }
  return headers;
}

export function validateSubmittedColumnMapping(
  sourceHeaders: readonly string[],
  mapping: Record<string, unknown>
): { ok: true } | { ok: false; message: string } {
  const known = new Set(sourceHeaders);
  const owner = new Map<string, string[]>();
  for (const [field, header] of Object.entries(mapping)) {
    if (field === "skip" || header == null || header === "") continue;
    if (!CORRECTABLE.has(field)) {
      return { ok: false, message: "Import mapping contains an unknown field." };
    }
    if (typeof header !== "string" || !known.has(header)) {
      return {
        ok: false,
        message: "Import mapping refers to a column that is not in the file.",
      };
    }
    const fields = owner.get(header) ?? [];
    fields.push(field);
    owner.set(header, fields);
  }
  for (const [header, fields] of Array.from(owner.entries())) {
    if (fields.length < 2) continue;
    const sharedName =
      fields.length === 2 &&
      fields.includes("last_name") &&
      fields.includes("first_name") &&
      isCombinedSurnameFirstHeader(header);
    if (!sharedName) {
      return {
        ok: false,
        message: "Each source column can be mapped to only one field.",
      };
    }
  }
  return { ok: true };
}

function parseCorrections(
  value: unknown,
  rowNumbers: ReadonlySet<number>
): { ok: true; corrections: ImportFieldCorrection[] } | { ok: false; message: string } {
  if (value == null) return { ok: true, corrections: [] };
  if (!Array.isArray(value)) {
    return { ok: false, message: "Import corrections are invalid." };
  }
  if (value.length > rowNumbers.size * CORRECTABLE_FIELDS.length) {
    return { ok: false, message: "Import corrections are invalid." };
  }
  const seen = new Set<string>();
  const corrections: ImportFieldCorrection[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      return { ok: false, message: "Import corrections are invalid." };
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.rowNumber !== "number" || !Number.isInteger(record.rowNumber)) {
      return { ok: false, message: "Import corrections are invalid." };
    }
    const rowNumber = record.rowNumber;
    if (!rowNumbers.has(rowNumber)) {
      return { ok: false, message: "Import corrections refer to a missing row." };
    }
    if (typeof record.field !== "string" || !CORRECTABLE.has(record.field)) {
      return { ok: false, message: "Import corrections contain an unknown field." };
    }
    const field = record.field as ImportFieldCorrection["field"];
    const rawValue = record.value;
    let correctionValue: string | null;
    if (rawValue === null) {
      correctionValue = null;
    } else if (typeof rawValue === "string" && rawValue.length <= CORRECTION_VALUE_LIMIT) {
      correctionValue = rawValue;
    } else {
      return { ok: false, message: "Import corrections are invalid." };
    }
    const key = `${rowNumber}:${field}`;
    if (seen.has(key)) {
      return { ok: false, message: "Import corrections repeat a field." };
    }
    seen.add(key);
    corrections.push({
      rowNumber,
      field,
      value: correctionValue,
    });
  }
  return { ok: true, corrections };
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(n: number, x: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** SHA-256 hex digest. Pure so the import wizard bundle never loads node:crypto. */
export function sha256Hex(text: string): string {
  const bytes = Array.from(new TextEncoder().encode(text));
  const bitLength = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  const high = Math.floor(bitLength / 0x100000000);
  const low = bitLength >>> 0;
  for (let shift = 24; shift >= 0; shift -= 8) bytes.push((high >>> shift) & 0xff);
  for (let shift = 24; shift >= 0; shift -= 8) bytes.push((low >>> shift) & 0xff);

  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ];
  const w = new Array<number>(64);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const start = offset + i * 4;
      w[i] =
        ((bytes[start] << 24) |
          (bytes[start + 1] << 16) |
          (bytes[start + 2] << 8) |
          bytes[start + 3]) >>>
        0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h[0];
    let b = h[1];
    let c = h[2];
    let d = h[3];
    let e = h[4];
    let f = h[5];
    let g = h[6];
    let hh = h[7];
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  return h.map((word) => word.toString(16).padStart(8, "0")).join("");
}

function sortedEntries(record: Record<string, string>): Array<[string, string]> {
  return Object.keys(record)
    .sort()
    .map((key) => [key, record[key]!]);
}

export function canonicalImportFingerprint(input: {
  rows: readonly ImportRow[];
  decisions: {
    pairs: Record<string, string>;
    clusters: Record<string, string>;
    rows: Record<string, { status: string; note: string | null }>;
  };
  recommendations: Record<
    string,
    { decision: string; basis: string; confidence: string }
  >;
}): string {
  const body = {
    rows: input.rows
      .map((row) => ({
        rowNumber: row.rowNumber,
        selected: row.selected === true,
        external_code: row.mapped.external_code,
        first_name: row.mapped.first_name,
        last_name: row.mapped.last_name,
        parent_names_raw: row.mapped.parent_names_raw,
        date_of_birth: row.mapped.date_of_birth,
        gender: row.mapped.gender,
        oib: row.mapped.oib,
        phone: row.mapped.phone,
        address: row.mapped.address,
        email: row.mapped.email,
      }))
      .sort((a, b) => a.rowNumber - b.rowNumber),
    decisions: {
      pairs: sortedEntries(input.decisions.pairs),
      clusters: sortedEntries(input.decisions.clusters),
      rows: Object.keys(input.decisions.rows)
        .sort()
        .map((id) => ({
          id,
          status: input.decisions.rows[id]!.status,
          note: input.decisions.rows[id]!.note,
        })),
    },
    recommendations: Object.keys(input.recommendations)
      .sort()
      .map((id) => ({
        id,
        decision: input.recommendations[id]!.decision,
        basis: input.recommendations[id]!.basis,
        confidence: input.recommendations[id]!.confidence,
      })),
  };
  return sha256Hex(JSON.stringify(body));
}

/**
 * Rebuild mapped values from source cells and the submitted mapping.
 * Client mapped fields are discarded. Explicit corrections win after that.
 */
export function canonicalizeMemberImport(input: {
  rows: readonly ImportRow[];
  mapping: Record<string, unknown>;
  corrections: unknown;
  decisions: {
    pairs: Record<string, string>;
    clusters: Record<string, string>;
    rows: Record<string, { status: string; note: string | null }>;
  };
  recommendations: Record<
    string,
    { decision: string; basis: string; confidence: string }
  >;
}): { ok: true; result: CanonicalMemberImport } | { ok: false; message: string } {
  const headers = sourceHeadersOf(input.rows);
  const mappingCheck = validateSubmittedColumnMapping(headers, input.mapping);
  if (mappingCheck.ok === false) return mappingCheck;
  const rowNumbers = new Set(input.rows.map((row) => row.rowNumber));
  const parsedCorrections = parseCorrections(input.corrections, rowNumbers);
  if (parsedCorrections.ok === false) return parsedCorrections;
  const correctionsByRow = new Map<number, ImportFieldCorrection[]>();
  for (const correction of parsedCorrections.corrections) {
    const list = correctionsByRow.get(correction.rowNumber) ?? [];
    list.push(correction);
    correctionsByRow.set(correction.rowNumber, list);
  }

  const rows = input.rows.map((row) => {
    const mapped = applyColumnMapping(row.source, input.mapping as ColumnMapping);
    let nameCorrected = false;
    for (const correction of correctionsByRow.get(row.rowNumber) ?? []) {
      mapped[correction.field] =
        correction.field === "date_of_birth"
          ? correction.value == null
            ? null
            : parseImportDate(correction.value) ?? correction.value
          : correction.value;
      if (correction.field === "first_name" || correction.field === "last_name") {
        nameCorrected = true;
      }
    }
    if (nameCorrected) mapped.nameParse = null;
    return { ...row, mapped };
  });

  return {
    ok: true,
    result: {
      rows,
      fingerprint: canonicalImportFingerprint({
        rows,
        decisions: input.decisions,
        recommendations: input.recommendations,
      }),
    },
  };
}
