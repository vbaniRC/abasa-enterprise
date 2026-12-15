/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/dates.test.ts
 */
import assert from "node:assert/strict";

import { validateDob } from "./dates";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const fixedNow = new Date(Date.UTC(2024, 5, 15)); // 2024-06-15

pass("empty DOB is not invented as today", () => {
  const r = validateDob("", fixedNow);
  assert.equal(r.empty, true);
  assert.equal(r.iso, null);
  assert.equal(r.valid, false);
});

pass("parses ISO and HR DD.MM.YYYY", () => {
  assert.equal(validateDob("2012-03-15", fixedNow).iso, "2012-03-15");
  assert.equal(validateDob("15.05.2011", fixedNow).iso, "2011-05-15");
  assert.equal(validateDob("1/7/2010", fixedNow).iso, "2010-07-01");
});

pass("flags future dates", () => {
  const r = validateDob("2099-01-01", fixedNow);
  assert.equal(r.future, true);
  assert.equal(r.valid, false);
  assert.equal(r.iso, "2099-01-01");
});

pass("flags impossible calendar dates", () => {
  const r = validateDob("31.02.2010", fixedNow);
  assert.equal(r.impossible, true);
  assert.equal(r.iso, null);

  const junk = validateDob("not-a-date", fixedNow);
  assert.equal(junk.impossible, true);
});

pass("accepts real past dates as valid", () => {
  const r = validateDob("2010-07-01", fixedNow);
  assert.equal(r.valid, true);
  assert.equal(r.future, false);
  assert.equal(r.impossible, false);
});

console.log("\nAll dates tests passed.");
