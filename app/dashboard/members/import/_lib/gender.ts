/**
 * Gender mapping for import preview labels only.
 * While MEMBERS_IDENTITY_COLUMNS_ENABLED is false, always schemaUnsupported
 * (production has no gender column). Flip the gate after migration.
 */

import { MEMBERS_IDENTITY_COLUMNS_ENABLED } from "../../_lib/schema-extension";

export type GenderPreview = "Muški" | "Ženski" | "Ostalo" | null;

export type GenderValidation = {
  raw: string | null;
  /** Preview label; never persisted while identity columns are disabled. */
  preview: GenderPreview;
  recognized: boolean;
  empty: boolean;
  /** True while members schema cannot store gender (flag false). */
  schemaUnsupported: boolean;
};

function genderSchemaUnsupported(): boolean {
  return !MEMBERS_IDENTITY_COLUMNS_ENABLED;
}

const MALE = new Set([
  "m",
  "muški",
  "muski",
  "muško",
  "musko",
  "male",
  "man",
  "boy",
]);

const FEMALE = new Set([
  "ž",
  "z",
  "ženska",
  "zenska",
  "ženski",
  "zenski",
  "žensko",
  "zensko",
  "female",
  "woman",
  "girl",
  "f",
]);

const OTHER = new Set(["ostalo", "other", "x", "nb", "neodređeno", "neodredeno"]);

function foldHr(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFC")
    .replace(/ž/g, "ž")
    .replace(/đ/g, "đ");
}

/**
 * Map common HR/EN gender tokens to preview labels.
 * Unrecognized non-empty values keep recognized=false (caller may warn).
 */
export function mapGender(raw: string | null | undefined): GenderValidation {
  const schemaUnsupported = genderSchemaUnsupported();

  if (raw == null) {
    return {
      raw: null,
      preview: null,
      recognized: false,
      empty: true,
      schemaUnsupported,
    };
  }

  const trimmed = String(raw).trim();
  if (trimmed.length === 0) {
    return {
      raw: null,
      preview: null,
      recognized: false,
      empty: true,
      schemaUnsupported,
    };
  }

  const key = foldHr(trimmed);
  // Single-letter Z/Ž without diacritic often means female in HR exports.
  const asciiKey = key
    .replace(/ž/g, "z")
    .replace(/š/g, "s")
    .replace(/č/g, "c")
    .replace(/ć/g, "c")
    .replace(/đ/g, "d");

  if (MALE.has(key) || MALE.has(asciiKey)) {
    return {
      raw: trimmed,
      preview: "Muški",
      recognized: true,
      empty: false,
      schemaUnsupported,
    };
  }

  if (FEMALE.has(key) || FEMALE.has(asciiKey) || key === "ž" || asciiKey === "z") {
    return {
      raw: trimmed,
      preview: "Ženski",
      recognized: true,
      empty: false,
      schemaUnsupported,
    };
  }

  if (OTHER.has(key) || OTHER.has(asciiKey)) {
    return {
      raw: trimmed,
      preview: "Ostalo",
      recognized: true,
      empty: false,
      schemaUnsupported,
    };
  }

  return {
    raw: trimmed,
    preview: null,
    recognized: false,
    empty: false,
    schemaUnsupported,
  };
}
