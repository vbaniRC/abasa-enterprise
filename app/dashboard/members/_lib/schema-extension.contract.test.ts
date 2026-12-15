/**
 * App-compat gate for Members Schema Extension 1.1 (Agent 2).
 * Run: npx --yes tsx app/dashboard/members/_lib/schema-extension.contract.test.ts
 */

import assert from "node:assert/strict";

import {
  MEMBERS_IDENTITY_COLUMN_FIELDS,
  MEMBERS_IDENTITY_COLUMNS_ENABLED,
  membersIdentityUnsupportedFields,
} from "./schema-extension";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  SCHEMA_UNSUPPORTED_FIELDS,
} from "../import/_lib/types";
import { mapGender } from "../import/_lib/gender";
import { executeMemberImport } from "../import/_lib/execute";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("MEMBERS_IDENTITY_COLUMNS_ENABLED remains false until owner migration", () => {
  assert.equal(MEMBERS_IDENTITY_COLUMNS_ENABLED, false);
});

pass("IMPORT_PRODUCTION_WRITES_ENABLED remains false", () => {
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

pass("schemaUnsupported lists the four identity fields while flag is false", () => {
  assert.deepEqual(
    [...membersIdentityUnsupportedFields()],
    [...MEMBERS_IDENTITY_COLUMN_FIELDS]
  );
  assert.deepEqual(
    [...SCHEMA_UNSUPPORTED_FIELDS].sort(),
    ["address", "external_code", "gender", "oib"].sort()
  );
});

pass("mapGender.schemaUnsupported is true while flag is false", () => {
  assert.equal(mapGender("M").schemaUnsupported, true);
  assert.equal(mapGender("Ž").schemaUnsupported, true);
  assert.equal(mapGender(null).schemaUnsupported, true);
});

pass("execute idempotency messaging still cites missing oib/external_code", () => {
  const result = executeMemberImport({
    clubId: "club",
    mode: "dry_run",
    rows: [],
  });
  assert.equal(result.persisted, false);
  assert.match(result.message, /lacks oib and external_code/i);
  assert.match(result.message, /IMPORT_PRODUCTION_WRITES_ENABLED=false/);
});

console.log("\nAll schema-extension app-compat contract checks passed.");
