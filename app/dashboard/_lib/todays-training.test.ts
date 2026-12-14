import assert from "node:assert/strict";

import { clubLocalTodayIso } from "@/app/dashboard/_lib/dashboard-welcome";
import { todaysTrainingDateIso } from "@/app/dashboard/_lib/todays-training-date";
import {
  formatScheduleTime,
  formatScheduleTimeRange,
} from "@/app/dashboard/schedules/_lib/time";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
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

console.log("Today's Training helper tests complete.");
