import assert from "node:assert/strict";

import { coachSummary } from "@/app/dashboard/_components/TodaysTraining";
import { clubLocalTodayIso } from "@/app/dashboard/_lib/dashboard-welcome";
import { todaysTrainingDateIso } from "@/app/dashboard/_lib/todays-training-date";
import type { TodaysTrainingSession } from "@/app/dashboard/_lib/todays-training";
import {
  formatScheduleTime,
  formatScheduleTimeRange,
} from "@/app/dashboard/schedules/_lib/time";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

function sampleSession(
  coaches: TodaysTrainingSession["coaches"]
): TodaysTrainingSession {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    sessionDate: "2026-12-14",
    startTime: "09:00",
    endTime: "10:00",
    status: "scheduled",
    groupId: "00000000-0000-4000-8000-000000000002",
    groupName: "U12",
    locationId: "00000000-0000-4000-8000-000000000003",
    locationName: "Hall A",
    coaches,
  };
}

pass("todaysTrainingDateIso matches clubLocalTodayIso (Europe/Zagreb)", () => {
  const now = new Date("2026-12-14T23:30:00.000Z");
  assert.equal(todaysTrainingDateIso(now), clubLocalTodayIso(now));
  assert.equal(todaysTrainingDateIso(now), "2026-12-15");
});

pass("todaysTrainingDateIso returns YYYY-MM-DD", () => {
  const iso = todaysTrainingDateIso(new Date("2026-12-14T10:00:00.000Z"));
  assert.match(iso, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(iso, "2026-12-14");
});

pass("formatScheduleTime normalizes HH:MM:SS for Today's Training rows", () => {
  assert.equal(formatScheduleTime("09:30:00"), "09:30");
  assert.equal(formatScheduleTime("18:05"), "18:05");
  assert.equal(formatScheduleTimeRange("09:30:00", "10:30:00"), "09:30–10:30");
});

pass("coachSummary reports unassigned when no coaches", () => {
  assert.equal(coachSummary(sampleSession([])), "No coach assigned");
});

pass("coachSummary keeps assigned coaches without names visible", () => {
  assert.equal(
    coachSummary(
      sampleSession([{ profileId: "p1", fullName: null }, { profileId: "p2", fullName: "  " }])
    ),
    "2 coaches assigned"
  );
  assert.equal(
    coachSummary(sampleSession([{ profileId: "p1", fullName: null }])),
    "Coach assigned"
  );
});

pass("coachSummary prefers coach names when present", () => {
  assert.equal(
    coachSummary(
      sampleSession([
        { profileId: "p1", fullName: "Ana" },
        { profileId: "p2", fullName: null },
      ])
    ),
    "Ana"
  );
});

console.log("Today's Training helper tests complete.");
