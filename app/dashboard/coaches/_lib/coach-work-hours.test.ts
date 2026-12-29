import assert from "node:assert/strict";

import {
  canApproveWorkRecord,
  canEditWorkRecord,
  durationMinutesFromLocalRange,
  durationMinutesFromTimestamps,
  otherWorkRequiresDescription,
  previewDurationMinutes,
  validateDurationMinutes,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { coachWorkHoursMessages } from "@/app/dashboard/coaches/_lib/coach-work-hours-i18n";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("duration uses actual start and end, including midnight", () => {
  assert.equal(previewDurationMinutes("18:00", "19:30"), 90);
  assert.equal(previewDurationMinutes("22:00", "01:00"), 180);
  assert.equal(previewDurationMinutes("10:00", "10:00"), 0);
  assert.equal(
    durationMinutesFromTimestamps(
      "2026-12-20T21:00:00.000Z",
      "2026-12-21T00:00:00.000Z"
    ),
    180
  );
});

pass("duration uses timezone instants across daylight saving", () => {
  assert.equal(
    durationMinutesFromLocalRange({
      workDate: "2026-03-29",
      startLocal: "01:30",
      endLocal: "03:30",
      timeZone: "Europe/Zagreb",
    }),
    60
  );
  assert.equal(
    durationMinutesFromLocalRange({
      workDate: "2026-10-25",
      startLocal: "01:30",
      endLocal: "03:30",
      timeZone: "Europe/Zagreb",
    }),
    180
  );
  assert.equal(
    durationMinutesFromLocalRange({
      workDate: "2026-12-21",
      startLocal: "22:00",
      endLocal: "01:00",
      timeZone: "Europe/Zagreb",
    }),
    180
  );
});

pass("zero, negative, and over-max durations are rejected", () => {
  assert.equal(validateDurationMinutes(0), "Work duration must be greater than zero.");
  assert.equal(validateDurationMinutes(-5), "Work duration must be greater than zero.");
  assert.equal(
    validateDurationMinutes(1441),
    "Work duration cannot exceed 24 hours."
  );
  assert.equal(validateDurationMinutes(90), null);
});

pass("OTHER work requires a meaningful description", () => {
  assert.equal(otherWorkRequiresDescription("OTHER", ""), true);
  assert.equal(otherWorkRequiresDescription("OTHER", "ab"), true);
  assert.equal(otherWorkRequiresDescription("OTHER", "Prep"), false);
  assert.equal(otherWorkRequiresDescription("TRAINING", ""), false);
});

pass("approved records stay locked and self-approval is blocked", () => {
  assert.equal(canEditWorkRecord("approved"), false);
  assert.equal(canEditWorkRecord("submitted"), false);
  assert.equal(canEditWorkRecord("draft"), true);
  assert.equal(canEditWorkRecord("rejected"), true);
  assert.equal(
    canApproveWorkRecord({
      status: "submitted",
      submittedBy: "actor",
      actorId: "actor",
      isManager: true,
    }),
    false
  );
  assert.equal(
    canApproveWorkRecord({
      status: "submitted",
      submittedBy: "coach",
      actorId: "admin",
      isManager: true,
    }),
    true
  );
  assert.equal(
    canApproveWorkRecord({
      status: "submitted",
      submittedBy: "coach",
      actorId: "coach",
      isManager: false,
    }),
    false
  );
});

pass("work hours copy is catalogued in English and Croatian", () => {
  assert.equal(coachWorkHoursMessages("en").workHours, "Work Hours");
  assert.equal(coachWorkHoursMessages("hr").workHours, "Radni sati");
  assert.equal(
    coachWorkHoursMessages("en").measuredTime,
    "Automatically measured time"
  );
  assert.equal(
    coachWorkHoursMessages("en").approvedTime,
    "Manager-approved time"
  );
});
