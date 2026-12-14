import assert from "node:assert/strict";

import {
  clubLocalTodayIso,
  firstNameFromFullName,
} from "@/app/dashboard/_lib/dashboard-welcome";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("firstNameFromFullName returns first token", () => {
  assert.equal(firstNameFromFullName("Ana Marić"), "Ana");
  assert.equal(firstNameFromFullName("  Robert  "), "Robert");
});

pass("firstNameFromFullName returns null when missing", () => {
  assert.equal(firstNameFromFullName(null), null);
  assert.equal(firstNameFromFullName(undefined), null);
  assert.equal(firstNameFromFullName("   "), null);
  assert.equal(firstNameFromFullName(""), null);
});

pass("clubLocalTodayIso returns YYYY-MM-DD for Europe/Zagreb", () => {
  const iso = clubLocalTodayIso(new Date("2026-12-14T23:30:00.000Z"));
  assert.match(iso, /^\d{4}-\d{2}-\d{2}$/);
  // 23:30 UTC on Dec 14 is already Dec 15 in Europe/Zagreb (UTC+1).
  assert.equal(iso, "2026-12-15");
});

console.log("Dashboard welcome helper tests complete.");
