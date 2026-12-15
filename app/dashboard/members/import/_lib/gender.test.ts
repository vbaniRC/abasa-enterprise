/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/gender.test.ts
 */
import assert from "node:assert/strict";

import { MEMBERS_IDENTITY_COLUMNS_ENABLED } from "../../_lib/schema-extension";
import { mapGender } from "./gender";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("identity columns flag remains false (gender stays schemaUnsupported)", () => {
  assert.equal(MEMBERS_IDENTITY_COLUMNS_ENABLED, false);
});

pass("maps male tokens to Muški", () => {
  for (const raw of ["M", "m", "muški", "Muski", "male"]) {
    const r = mapGender(raw);
    assert.equal(r.preview, "Muški", raw);
    assert.equal(r.recognized, true);
    assert.equal(r.schemaUnsupported, true);
  }
});

pass("maps female tokens including Ž/Z to Ženski", () => {
  for (const raw of ["Ž", "Z", "ž", "ženska", "zenska", "female", "F"]) {
    const r = mapGender(raw);
    assert.equal(r.preview, "Ženski", raw);
    assert.equal(r.recognized, true);
    assert.equal(r.schemaUnsupported, true);
  }
});

pass("empty and unrecognized", () => {
  assert.equal(mapGender("").empty, true);
  assert.equal(mapGender(null).preview, null);

  const unk = mapGender("nepoznato-xyz");
  assert.equal(unk.recognized, false);
  assert.equal(unk.preview, null);
  assert.equal(unk.schemaUnsupported, true);
});

pass("always schemaUnsupported even when recognized", () => {
  assert.equal(mapGender("M").schemaUnsupported, true);
  assert.equal(mapGender("Ž").schemaUnsupported, true);
});

console.log("\nAll gender tests passed.");
