/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/validate.test.ts
 */
import assert from "node:assert/strict";

import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  SCHEMA_UNSUPPORTED_FIELDS,
  type MappedImportValues,
} from "./types";
import { MEMBERS_IDENTITY_COLUMNS_ENABLED } from "../../_lib/schema-extension";
import { hasBlockingErrors, validateMappedRow } from "./validate";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("identity columns flag false keeps SCHEMA_UNSUPPORTED_FIELDS populated", () => {
  assert.equal(MEMBERS_IDENTITY_COLUMNS_ENABLED, false);
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
  assert.deepEqual(
    [...SCHEMA_UNSUPPORTED_FIELDS].sort(),
    ["address", "external_code", "gender", "oib"].sort()
  );
});

function baseMapped(
  overrides: Partial<MappedImportValues> = {}
): MappedImportValues {
  return {
    external_code: null,
    first_name: "Ana",
    last_name: "Horvat",
    parent_names_raw: null,
    date_of_birth: "2012-03-15",
    gender: null,
    oib: null,
    phone: null,
    address: null,
    email: "ana@example.test",
    nameParse: null,
    ...overrides,
  };
}

const now = new Date(Date.UTC(2024, 5, 15));

pass("requires first_name and last_name for import_as_new", () => {
  const r = validateMappedRow(
    baseMapped({ first_name: "", last_name: "  " }),
    { now }
  );
  const codes = r.issues.map((i) => i.code);
  assert.ok(codes.includes("required_first_name"));
  assert.ok(codes.includes("required_last_name"));
  assert.equal(hasBlockingErrors(r.issues), true);
});

pass("missing email is warning noting createMember limitation", () => {
  const r = validateMappedRow(baseMapped({ email: null }), { now });
  const emailIssue = r.issues.find((i) => i.code === "missing_email");
  assert.ok(emailIssue);
  assert.equal(emailIssue?.severity, "warning");
  assert.match(emailIssue?.message ?? "", /email/i);
  assert.equal(hasBlockingErrors(r.issues), false);
});

pass("malformed OIB is error; checksum fail is warning; empty is info", () => {
  const malformed = validateMappedRow(baseMapped({ oib: "123" }), { now });
  assert.equal(
    malformed.issues.find((i) => i.code === "oib_malformed")?.severity,
    "error"
  );

  const checksum = validateMappedRow(baseMapped({ oib: "00000000000" }), {
    now,
  });
  assert.equal(
    checksum.issues.find((i) => i.code === "oib_checksum")?.severity,
    "warning"
  );

  const empty = validateMappedRow(baseMapped({ oib: "" }), { now });
  assert.equal(
    empty.issues.find((i) => i.code === "oib_empty")?.severity,
    "info"
  );
});

pass("marks schemaUnsupported for oib/gender/address/external_code", () => {
  const r = validateMappedRow(
    baseMapped({
      oib: "12345678903",
      gender: "Ž",
      address: "Ulica 1",
      external_code: "1001",
    }),
    { now }
  );

  assert.deepEqual(
    [...r.schemaUnsupported].sort(),
    ["address", "external_code", "gender", "oib"].sort()
  );
  assert.equal(r.normalized.genderPreview, "Ženski");
  assert.equal(r.normalized.oib, "12345678903");
  // Persistence is not invented — schemaUnsupported carries those fields.
  assert.ok(r.issues.some((i) => i.code === "gender_schema_unsupported"));
  assert.ok(r.issues.some((i) => i.code === "oib_schema_unsupported"));
  assert.ok(r.issues.some((i) => i.code === "address_schema_unsupported"));
});

pass("invalid email is error; future DOB is error", () => {
  const r = validateMappedRow(
    baseMapped({ email: "bad-email", date_of_birth: "2099-01-01" }),
    { now }
  );
  assert.ok(r.issues.some((i) => i.code === "invalid_email"));
  assert.ok(r.issues.some((i) => i.code === "dob_future"));
  assert.equal(hasBlockingErrors(r.issues), true);
});

pass("unparseable DOB raw text is impossible error not empty info", () => {
  const r = validateMappedRow(baseMapped({ date_of_birth: "not-a-date" }), {
    now,
  });
  assert.ok(r.issues.some((i) => i.code === "dob_impossible"));
  assert.equal(
    r.issues.some((i) => i.code === "dob_empty"),
    false
  );
  assert.equal(hasBlockingErrors(r.issues), true);
});

pass("normalizes unambiguous HR phone but keeps original", () => {
  const r = validateMappedRow(baseMapped({ phone: "091 111 2222" }), { now });
  assert.equal(r.normalized.phoneOriginal, "091 111 2222");
  assert.equal(r.normalized.phoneNormalized, "+385911112222");
});

console.log("\nAll validate tests passed.");
