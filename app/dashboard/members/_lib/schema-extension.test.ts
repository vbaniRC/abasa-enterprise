/**
 * Run: npx --yes tsx app/dashboard/members/_lib/schema-extension.test.ts
 */

import assert from "node:assert/strict";

import {
  MEMBERS_IDENTITY_COLUMNS_ENABLED,
  membersIdentityUnsupportedFields,
} from "./schema-extension";
import { IMPORT_PRODUCTION_WRITES_ENABLED } from "../import/_lib/types";
import { validateOib, normalizeOibInput } from "../import/_lib/oib";
import { validateMappedRow } from "../import/_lib/validate";
import type { MappedImportValues } from "../import/_lib/types";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

function baseMapped(over: Partial<MappedImportValues> = {}): MappedImportValues {
  return {
    external_code: null,
    first_name: "Ana",
    last_name: "Horvat",
    parent_names_raw: null,
    date_of_birth: "2010-01-01",
    gender: null,
    oib: null,
    phone: null,
    address: null,
    email: null,
    nameParse: null,
    ...over,
  };
}

pass("identity columns remain disabled", () => {
  assert.equal(MEMBERS_IDENTITY_COLUMNS_ENABLED, false);
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

pass("existing member without new fields validates", () => {
  const r = validateMappedRow(baseMapped(), { now: new Date("2024-01-01") });
  assert.ok(!r.issues.some((i) => i.severity === "error"));
});

pass("valid OIB with leading zeros stays text", () => {
  const raw = "00000000001";
  assert.equal(normalizeOibInput(raw), "00000000001");
  const v = validateOib(raw);
  assert.equal(v.formatValid, true);
  assert.equal(typeof v.normalized, "string");
  assert.equal(v.normalized, "00000000001");
});

pass("invalid OIB marked malformed", () => {
  const v = validateOib("123");
  assert.equal(v.formatValid, false);
});

pass("empty OIB allowed for foreign members", () => {
  const v = validateOib("");
  assert.equal(v.empty, true);
  const r = validateMappedRow(baseMapped({ oib: "" }), {
    now: new Date("2024-01-01"),
  });
  assert.ok(r.issues.every((i) => i.code !== "oib_malformed"));
});

pass("schemaUnsupported still lists four identity fields", () => {
  assert.deepEqual(
    [...membersIdentityUnsupportedFields()],
    ["external_code", "oib", "gender", "address"]
  );
  const r = validateMappedRow(
    baseMapped({
      oib: "12345678903",
      gender: "M",
      address: "Ulica 1",
      external_code: "1001",
    }),
    { now: new Date("2024-01-01") }
  );
  assert.deepEqual(
    [...r.schemaUnsupported].sort(),
    ["address", "external_code", "gender", "oib"].sort()
  );
});

pass("empty optional values stay null-safe", () => {
  const r = validateMappedRow(
    baseMapped({
      external_code: "",
      gender: "",
      address: "",
      oib: null,
      email: "",
      phone: "",
    }),
    { now: new Date("2024-01-01") }
  );
  assert.equal(r.normalized.external_code, null);
  assert.equal(r.normalized.oib, null);
});

console.log("\nAll schema-extension unit checks passed.");
