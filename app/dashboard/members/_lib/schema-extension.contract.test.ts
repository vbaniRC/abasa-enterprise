/**
 * App-compat gate for Members Schema Extension 1.1 / Import 1.2.
 * Run: npx --yes tsx app/dashboard/members/_lib/schema-extension.contract.test.ts
 */

import assert from "node:assert/strict";

import {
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

pass("MEMBERS_IDENTITY_COLUMNS_ENABLED is true after production migration", () => {
  assert.equal(MEMBERS_IDENTITY_COLUMNS_ENABLED, true);
});

pass("IMPORT_PRODUCTION_WRITES_ENABLED remains false", () => {
  assert.equal(IMPORT_PRODUCTION_WRITES_ENABLED, false);
});

pass("schemaUnsupported is empty while identity columns are enabled", () => {
  assert.deepEqual([...membersIdentityUnsupportedFields()], []);
  assert.deepEqual([...SCHEMA_UNSUPPORTED_FIELDS], []);
});

pass("mapGender.schemaUnsupported is false while flag is true", () => {
  assert.equal(mapGender("M").schemaUnsupported, false);
  assert.equal(mapGender("Ž").schemaUnsupported, false);
  assert.equal(mapGender(null).schemaUnsupported, false);
});

pass("execute idempotency messaging cites enabled identity columns", () => {
  const result = executeMemberImport({
    clubId: "club",
    mode: "dry_run",
    rows: [],
  });
  assert.equal(result.persisted, false);
  assert.match(result.message, /Identity columns enabled/i);
  assert.match(result.message, /oib\/external_code/i);
  assert.match(result.message, /IMPORT_PRODUCTION_WRITES_ENABLED=false/);
});

console.log("\nAll schema-extension app-compat contract checks passed.");
