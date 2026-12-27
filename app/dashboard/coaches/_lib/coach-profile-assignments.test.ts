import assert from "node:assert/strict";
import test from "node:test";

import {
  coachAccessStatusLabel,
  linkedLoginDisplayName,
  loginProfileRoleLabel,
} from "@/app/dashboard/coaches/_lib/coach-identity";
import {
  mapCoachScheduleAssignments,
  mapCoachSessionAssignments,
} from "@/app/dashboard/coaches/_lib/coach-profile-assignments";

const CLUB = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const COACH = "33333333-3333-4333-8333-333333333333";

test("profile identity labels stay explicit", () => {
  assert.equal(coachAccessStatusLabel(true), "Coach access enabled");
  assert.equal(coachAccessStatusLabel(false), "Coach access disabled");
  assert.equal(linkedLoginDisplayName("  Ana Horvat  "), "Ana Horvat");
  assert.equal(linkedLoginDisplayName(""), "Linked login");
  assert.equal(
    loginProfileRoleLabel({ role: "admin", is_owner: true }),
    "Owner"
  );
  assert.equal(
    loginProfileRoleLabel({ role: "admin", is_owner: false }),
    "Administrator"
  );
  assert.equal(
    loginProfileRoleLabel({ role: "coach", is_owner: false }),
    "Coach"
  );
});

test("schedule assignments stay on the explicit coach id", () => {
  const items = mapCoachScheduleAssignments(
    [
      {
        id: "slot-1",
        clubId: CLUB,
        coachId: COACH,
        groupName: "U14",
        locationName: "Hall A",
        weekday: 2,
        startTime: "18:00:00",
        endTime: "19:30:00",
        active: true,
      },
      {
        id: "slot-other-club",
        clubId: OTHER,
        coachId: COACH,
        groupName: "Other",
        locationName: "Hall B",
        weekday: 1,
        startTime: "10:00:00",
        endTime: "11:00:00",
        active: true,
      },
      {
        id: "slot-other-coach",
        clubId: CLUB,
        coachId: "44444444-4444-4444-8444-444444444444",
        groupName: "U12",
        locationName: "Hall A",
        weekday: 3,
        startTime: "17:00:00",
        endTime: "18:00:00",
        active: true,
      },
    ],
    CLUB,
    COACH
  );

  assert.equal(items.length, 1);
  assert.equal(items[0]?.name, "U14");
  assert.equal(items[0]?.statusLabel, "Active");
  assert.match(items[0]?.scheduleLabel ?? "", /Tuesday/);
  assert.equal(items[0]?.href, "/dashboard/schedules/slot-1");
});

test("session assignments keep upcoming scheduled rows only", () => {
  const items = mapCoachSessionAssignments(
    [
      {
        id: "session-past",
        clubId: CLUB,
        groupName: "U14",
        locationName: "Hall A",
        sessionDate: "2026-12-20",
        startTime: "18:00:00",
        endTime: "19:30:00",
        status: "scheduled",
        revokedAt: null,
      },
      {
        id: "session-cancelled",
        clubId: CLUB,
        groupName: "U14",
        locationName: "Hall A",
        sessionDate: "2026-12-29",
        startTime: "18:00:00",
        endTime: "19:30:00",
        status: "cancelled",
        revokedAt: null,
      },
      {
        id: "session-1",
        clubId: CLUB,
        groupName: "U14",
        locationName: "Hall A",
        sessionDate: "2026-12-28",
        startTime: "18:00:00",
        endTime: "19:30:00",
        status: "scheduled",
        revokedAt: null,
      },
      {
        id: "session-revoked",
        clubId: CLUB,
        groupName: "U14",
        locationName: "Hall A",
        sessionDate: "2026-12-29",
        startTime: "18:00:00",
        endTime: "19:30:00",
        status: "scheduled",
        revokedAt: "2026-12-20T10:00:00Z",
      },
      {
        id: "session-other",
        clubId: OTHER,
        groupName: "Other",
        locationName: "Hall B",
        sessionDate: "2026-12-28",
        startTime: "18:00:00",
        endTime: "19:30:00",
        status: "scheduled",
        revokedAt: null,
      },
    ],
    CLUB,
    "2026-12-27"
  );

  assert.equal(items.length, 1);
  assert.equal(items[0]?.name, "U14");
  assert.equal(items[0]?.statusLabel, "Scheduled");
  assert.match(items[0]?.scheduleLabel ?? "", /28\.12\.2026/);
  assert.equal(items[0]?.href, "/dashboard/training-sessions/session-1");
});
