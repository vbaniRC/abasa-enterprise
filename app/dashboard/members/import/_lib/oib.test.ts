/**
 * Run: npx --yes tsx app/dashboard/members/import/_lib/oib.test.ts
 */
import assert from "node:assert/strict";

import { normalizeOibInput, oibChecksumValid, validateOib } from "./oib";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("empty OIB is allowed (foreign members)", () => {
  const empty = validateOib("");
  assert.equal(empty.empty, true);
  assert.equal(empty.normalized, null);
  assert.equal(empty.formatValid, false);

  const blank = validateOib("   ");
  assert.equal(blank.empty, true);

  const missing = validateOib(null);
  assert.equal(missing.empty, true);
});

pass("normalizes spaces and keeps digits as text", () => {
  assert.equal(normalizeOibInput("123 456 789 03"), "12345678903");
  assert.equal(normalizeOibInput("123-456-789-03"), "12345678903");
});

pass("leading-zero OIB preserved as string", () => {
  const raw = "00000000001";
  assert.equal(normalizeOibInput(raw), raw);
  assert.equal(typeof normalizeOibInput(raw), "string");
  assert.equal(validateOib(raw).normalized, raw);
  assert.equal(validateOib(raw).checksumValid, true);
  assert.notEqual(String(Number(raw)), raw);
});

pass("malformed non-11-digit OIB fails format", () => {
  const short = validateOib("123");
  assert.equal(short.empty, false);
  assert.equal(short.formatValid, false);
  assert.equal(short.checksumValid, false);
  assert.equal(short.normalized, "123");

  const letters = validateOib("abcdefghijk");
  assert.equal(letters.formatValid, false);
});

pass("11-digit OIB with valid checksum passes", () => {
  // Control digit for 1234567890 is 3 (ISO 7064 MOD 11,10).
  const ok = validateOib("12345678903");
  assert.equal(ok.formatValid, true);
  assert.equal(ok.checksumValid, true);
  assert.equal(oibChecksumValid("12345678903"), true);
  assert.equal(oibChecksumValid("00000000001"), true);
});

pass("11-digit OIB with bad checksum fails checksum only", () => {
  const bad = validateOib("12345678901");
  assert.equal(bad.formatValid, true);
  assert.equal(bad.checksumValid, false);
  // Synthetic fixture-style all-zeros
  assert.equal(validateOib("00000000000").checksumValid, false);
});

console.log("\nAll oib tests passed.");
