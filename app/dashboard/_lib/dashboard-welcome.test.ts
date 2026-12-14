import assert from "node:assert/strict";

import {
  clubLocalTodayIso,
  firstNameFromFullName,
  isEmailShapedDisplayName,
  normalizeDisplayName,
  welcomeDisplayName,
} from "@/app/dashboard/_lib/dashboard-welcome";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("firstNameFromFullName returns first token", () => {
  assert.equal(firstNameFromFullName("Ana Marić"), "Ana");
  assert.equal(firstNameFromFullName("  Robert Crevatini "), "Robert");
});

pass("firstNameFromFullName returns null when missing or email-shaped", () => {
  assert.equal(firstNameFromFullName(null), null);
  assert.equal(firstNameFromFullName(undefined), null);
  assert.equal(firstNameFromFullName("   "), null);
  assert.equal(firstNameFromFullName(""), null);
  assert.equal(firstNameFromFullName("robert@gkaura.com"), null);
});

pass("clubLocalTodayIso returns YYYY-MM-DD for Europe/Zagreb", () => {
  const iso = clubLocalTodayIso(new Date("2026-12-14T23:30:00.000Z"));
  assert.match(iso, /^\d{4}-\d{2}-\d{2}$/);
  // 23:30 UTC on Dec 14 is already Dec 15 in Europe/Zagreb (UTC+1).
  assert.equal(iso, "2026-12-15");
});

pass("welcomeDisplayName prefers profile then auth metadata", () => {
  assert.equal(
    welcomeDisplayName("Profile Name", { full_name: "Meta Name" }),
    "Profile Name"
  );
  assert.equal(
    welcomeDisplayName(null, { full_name: "Meta Name" }),
    "Meta Name"
  );
  assert.equal(welcomeDisplayName("  ", { full_name: "Meta Name" }), "Meta Name");
  assert.equal(welcomeDisplayName(null, { full_name: 123 }), null);
  assert.equal(welcomeDisplayName(null, null), null);
});

pass("email-shaped values are never used as display names", () => {
  assert.equal(isEmailShapedDisplayName("robert@gkaura.com"), true);
  assert.equal(normalizeDisplayName("robert@gkaura.com"), null);
  assert.equal(
    welcomeDisplayName("robert@gkaura.com", {
      full_name: "robert@gkaura.com",
    }),
    null
  );
  assert.equal(
    welcomeDisplayName(null, { full_name: "robert@gkaura.com" }),
    null
  );
  assert.equal(firstNameFromFullName("Robert Crevatini"), "Robert");
});

console.log("Dashboard welcome helper tests complete.");
