import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  firstNameFromFullName,
  isEmailShapedDisplayName,
  normalizeDisplayName,
  welcomeDisplayName,
} from "@/app/dashboard/_lib/dashboard-welcome";
import type { AbasaPulseData } from "@/app/dashboard/_lib/abasa-pulse-data";

const source = readFileSync(
  resolve("app/dashboard/_lib/abasa-pulse-data.ts"),
  "utf8"
);

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const ABASA_PULSE_KEYS = [
  "userId",
  "firstName",
  "activeMembers",
  "todaysSessions",
  "todayIso",
  "available",
  "error",
] as const satisfies ReadonlyArray<keyof AbasaPulseData>;

pass("AbasaPulseData schema exposes the expected keys", () => {
  assert.deepEqual([...ABASA_PULSE_KEYS], [
    "userId",
    "firstName",
    "activeMembers",
    "todaysSessions",
    "todayIso",
    "available",
    "error",
  ]);
  assert.match(source, /export type AbasaPulseData/);
  for (const key of ABASA_PULSE_KEYS) {
    assert.match(source, new RegExp(`${key}:`));
  }
});

pass("greeting firstName uses welcome helpers and never email", () => {
  assert.equal(
    firstNameFromFullName(welcomeDisplayName("Ana Marić", null)),
    "Ana"
  );
  assert.equal(
    firstNameFromFullName(
      welcomeDisplayName(null, { full_name: "Robert Crevatini" })
    ),
    "Robert"
  );

  assert.equal(isEmailShapedDisplayName("robert@gkaura.com"), true);
  assert.equal(normalizeDisplayName("robert@gkaura.com"), null);
  assert.equal(
    welcomeDisplayName("robert@gkaura.com", {
      full_name: "robert@gkaura.com",
    }),
    null
  );
  assert.equal(
    firstNameFromFullName(
      welcomeDisplayName("robert@gkaura.com", {
        full_name: "coach@example.com",
      })
    ),
    null
  );

  assert.match(source, /welcomeDisplayName/);
  assert.match(source, /firstNameFromFullName/);
  assert.doesNotMatch(source, /profile\.email|user\.email|user_metadata\.email/);
});

pass("metrics reuse getClubOverviewMetrics (Dashboard 1.1 Active Members / Today's Sessions)", () => {
  assert.match(source, /getClubOverviewMetrics/);
  assert.match(
    source,
    /from "@\/app\/dashboard\/data"/
  );
  assert.match(source, /metrics\.activeMembers/);
  assert.match(source, /metrics\.todaysSessions/);
  assert.match(source, /metrics\.todayIso/);
  // Do not reimplement club-local "today" in this loader.
  assert.doesNotMatch(source, /clubLocalTodayIso/);
  assert.doesNotMatch(source, /Intl\.DateTimeFormat/);
});

pass("available:false when no clubId / cannot manage; no client club_id", () => {
  assert.match(source, /getDashboardAccess/);
  assert.match(source, /!access\.canManageClub\s*\|\|\s*!access\.clubId/);
  assert.match(source, /available:\s*false/);
  assert.match(source, /getClubOverviewMetrics\(access\.clubId\)/);
  // Never accept a client-supplied club id argument.
  assert.doesNotMatch(
    source,
    /getAbasaPulseData\s*\(\s*[^)]*club/i
  );
  assert.doesNotMatch(source, /searchParams|params\.club|body\.club/);
});

pass("metrics failure keeps available:true with null counts (no fake zeros)", () => {
  assert.match(source, /activeMembers:\s*null/);
  assert.match(source, /todaysSessions:\s*null/);
  assert.match(
    source,
    /available:\s*true[\s\S]*error:/
  );
  assert.doesNotMatch(
    source,
    /activeMembers:\s*0,\s*\n\s*todaysSessions:\s*0/
  );
});

pass("module is server-only", () => {
  assert.match(source, /import "server-only"/);
});

console.log("Abasa Pulse data loader tests complete.");
