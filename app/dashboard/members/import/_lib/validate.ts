/**
 * Row-level validation for Members Import 1.0.
 * Marks schemaUnsupported fields; does not invent OIB/gender/address persistence.
 */

import { validateDob } from "./dates";
import { mapGender } from "./gender";
import { validateOib } from "./oib";
import { validatePhone } from "./phone";
import {
  SCHEMA_UNSUPPORTED_FIELDS,
  type MappedImportValues,
  type SchemaUnsupportedField,
  type ValidationIssue,
} from "./types";

export type { SchemaUnsupportedField };

export type ValidateMappedRowResult = {
  issues: ValidationIssue[];
  schemaUnsupported: SchemaUnsupportedField[];
  /** Preview / normalised values — unsupported fields are never claimed persistable. */
  normalized: {
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    phoneOriginal: string | null;
    phoneNormalized: string | null;
    date_of_birth: string | null;
    oib: string | null;
    genderPreview: string | null;
    address: string | null;
    external_code: string | null;
  };
};

function trimOrNull(value: string | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isPlausibleEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function collectSchemaUnsupported(mapped: MappedImportValues): SchemaUnsupportedField[] {
  const present: SchemaUnsupportedField[] = [];

  for (const field of SCHEMA_UNSUPPORTED_FIELDS) {
    if (trimOrNull(mapped[field])) {
      present.push(field);
    }
  }

  return present;
}

/**
 * Validate a mapped import row.
 *
 * Required for import_as_new: first_name + last_name (non-empty).
 * Missing email → warning (createMember form still requires email; bulk
 * import allows none via email disposition — see email-disposition.ts).
 * Malformed OIB → error; checksum fail on 11-digit OIB → warning.
 * Empty OIB → info (foreign members OK).
 * Batch email disposition (shared → family_contact) is applied in pipeline.
 */
export function validateMappedRow(
  mapped: MappedImportValues,
  options?: { now?: Date }
): ValidateMappedRowResult {
  const issues: ValidationIssue[] = [];
  const now = options?.now ?? new Date();

  const first_name = trimOrNull(mapped.first_name);
  const last_name = trimOrNull(mapped.last_name);
  const emailRaw = trimOrNull(mapped.email);
  const address = trimOrNull(mapped.address);
  const external_code = trimOrNull(mapped.external_code);

  if (!first_name) {
    issues.push({
      field: "first_name",
      severity: "error",
      code: "required_first_name",
      message: "First name is required to import as new.",
    });
  }

  if (!last_name) {
    issues.push({
      field: "last_name",
      severity: "error",
      code: "required_last_name",
      message: "Last name is required to import as new.",
    });
  }

  if (mapped.nameParse?.ambiguous) {
    issues.push({
      field: "row",
      severity: "warning",
      code: "name_ambiguous",
      message:
        mapped.nameParse.reason ??
        "Name split is ambiguous; review first/last before import.",
    });
  }

  let email = emailRaw;
  if (!email) {
    issues.push({
      field: "email",
      severity: "warning",
      code: "missing_email",
      message:
        "Email is missing (disposition=none). The single-member createMember form still requires email; bulk import may persist members without members.email.",
    });
  } else if (!isPlausibleEmail(email)) {
    issues.push({
      field: "email",
      severity: "error",
      code: "invalid_email",
      message: "Email address is not valid.",
    });
    email = emailRaw;
  } else {
    email = email.toLowerCase();
  }

  const oibResult = validateOib(mapped.oib);
  if (oibResult.empty) {
    issues.push({
      field: "oib",
      severity: "info",
      code: "oib_empty",
      message:
        "OIB is empty (allowed for foreign members). Not stored on members in Import 1.0.",
    });
  } else if (!oibResult.formatValid) {
    issues.push({
      field: "oib",
      severity: "error",
      code: "oib_malformed",
      message: "OIB must be exactly 11 digits when provided.",
    });
  } else if (!oibResult.checksumValid) {
    issues.push({
      field: "oib",
      severity: "warning",
      code: "oib_checksum",
      message: "OIB has 11 digits but failed the checksum check.",
    });
  } else if (SCHEMA_UNSUPPORTED_FIELDS.includes("oib")) {
    issues.push({
      field: "oib",
      severity: "info",
      code: "oib_schema_unsupported",
      message: "OIB is valid but cannot be persisted (no members.oib column).",
    });
  }

  const phoneResult = validatePhone(mapped.phone);
  if (!phoneResult.empty && !phoneResult.unambiguous) {
    issues.push({
      field: "phone",
      severity: "info",
      code: "phone_kept_original",
      message: "Phone left as original (not unambiguously HR-normalisable).",
    });
  }

  const genderResult = mapGender(mapped.gender);
  if (!genderResult.empty && !genderResult.recognized) {
    issues.push({
      field: "gender",
      severity: "warning",
      code: "gender_unrecognized",
      message: `Unrecognized gender value "${genderResult.raw}".`,
    });
  }
  if (!genderResult.empty && genderResult.schemaUnsupported) {
    issues.push({
      field: "gender",
      severity: "info",
      code: "gender_schema_unsupported",
      message: "Gender is preview-only; members has no gender column.",
    });
  }

  const dobResult = validateDob(mapped.date_of_birth, now);
  if (dobResult.empty) {
    issues.push({
      field: "date_of_birth",
      severity: "info",
      code: "dob_empty",
      message: "Date of birth is empty (not defaulted to today).",
    });
  } else if (dobResult.impossible) {
    issues.push({
      field: "date_of_birth",
      severity: "error",
      code: "dob_impossible",
      message: "Date of birth is not a real calendar date.",
    });
  } else if (dobResult.future) {
    issues.push({
      field: "date_of_birth",
      severity: "error",
      code: "dob_future",
      message: "Date of birth cannot be in the future.",
    });
  }

  if (address && SCHEMA_UNSUPPORTED_FIELDS.includes("address")) {
    issues.push({
      field: "address",
      severity: "info",
      code: "address_schema_unsupported",
      message: "Address cannot be persisted (no members.address column).",
    });
  }

  if (external_code && SCHEMA_UNSUPPORTED_FIELDS.includes("external_code")) {
    issues.push({
      field: "external_code",
      severity: "info",
      code: "external_code_schema_unsupported",
      message: "External code (Šifra) cannot be persisted without a migration.",
    });
  }

  const schemaUnsupported = collectSchemaUnsupported(mapped);

  return {
    issues,
    schemaUnsupported,
    normalized: {
      first_name,
      last_name,
      email,
      phoneOriginal: phoneResult.original,
      phoneNormalized: phoneResult.normalized,
      date_of_birth: dobResult.iso,
      oib: oibResult.normalized,
      genderPreview: genderResult.preview,
      address,
      external_code,
    },
  };
}

/** True when the row has no error-severity issues (warnings/info OK). */
export function hasBlockingErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}
