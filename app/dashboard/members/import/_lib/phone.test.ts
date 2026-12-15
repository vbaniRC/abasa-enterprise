/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/phone.test.ts
 */
import assert from "node:assert/strict";

import { validatePhone } from "./phone";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("empty phone", () => {
  assert.equal(validatePhone("").empty, true);
  assert.equal(validatePhone(null).original, null);
});

pass("normalizes domestic 091 with spaces", () => {
  const r = validatePhone("091 111 2222");
  assert.equal(r.original, "091 111 2222");
  assert.equal(r.normalized, "+385911112222");
  assert.equal(r.unambiguous, true);
});

pass("normalizes 098 with separators", () => {
  const r = validatePhone("098/765-4321");
  assert.equal(r.normalized, "+385987654321");
  assert.equal(r.unambiguous, true);
});

pass("normalizes +385 and 00385", () => {
  assert.equal(validatePhone("+38598123456").normalized, "+38598123456");
  assert.equal(validatePhone("0038599111222").normalized, "+38599111222");
});

pass("keeps original when ambiguous", () => {
  const r = validatePhone("12345");
  assert.equal(r.original, "12345");
  assert.equal(r.normalized, null);
  assert.equal(r.unambiguous, false);

  const intl = validatePhone("+441234567890");
  assert.equal(intl.normalized, null);
  assert.equal(intl.original, "+441234567890");
});

console.log("\nAll phone tests passed.");
