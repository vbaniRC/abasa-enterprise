import assert from "node:assert/strict";

import {
  clubLocalDate,
  evaluateCoachAvailability,
  formatClubDateTime,
  rangesOverlap,
  scheduleForDate,
  validateWeeklyIntervals,
  weeklyIntervalsOverlap,
} from "@/app/dashboard/coaches/_lib/coach-availability";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const mondaySchedule = {
  effectiveStart: "2026-01-01",
  effectiveEnd: null,
  intervals: [
    { weekday: 1, startMinutes: 9 * 60, endMinutes: 12 * 60 },
    { weekday: 1, startMinutes: 16 * 60, endMinutes: 20 * 60 },
    { weekday: 3, startMinutes: 8 * 60, endMinutes: 14 * 60 },
  ],
};

function evaluate(overrides: Partial<Parameters<typeof evaluateCoachAvailability>[0]> = {}) {
  return evaluateCoachAvailability({
    coachId: "coach-a",
    startsAt: 100,
    endsAt: 160,
    localStartDate: "2026-12-21",
    localEndDate: "2026-12-21",
    localStartMinutes: 10 * 60,
    localEndMinutes: 11 * 60,
    schedules: [mondaySchedule],
    unavailability: [],
    sessions: [],
    ...overrides,
  });
}

pass("one interval covers a session inside it", () => {
  assert.equal(evaluate().status, "available");
});

pass("multiple intervals on one day stay separate", () => {
  const afternoon = evaluate({
    localStartMinutes: 17 * 60,
    localEndMinutes: 18 * 60,
  });
  assert.equal(afternoon.status, "available");
  const gap = evaluate({
    localStartMinutes: 13 * 60,
    localEndMinutes: 14 * 60,
  });
  assert.equal(gap.status, "unavailable");
  assert.equal(gap.reasons[0]?.code, "outside_weekly_availability");
});

pass("a weekday with no intervals is unavailable", () => {
  const tuesday = evaluate({
    localStartDate: "2026-12-22",
    localEndDate: "2026-12-22",
  });
  assert.equal(tuesday.status, "unavailable");
  assert.equal(tuesday.reasons[0]?.code, "unavailable_day");
});

pass("overlapping weekly intervals are rejected", () => {
  assert.equal(
    weeklyIntervalsOverlap([
      { weekday: 1, startMinutes: 9 * 60, endMinutes: 12 * 60 },
      { weekday: 1, startMinutes: 11 * 60, endMinutes: 13 * 60 },
    ]),
    true
  );
  assert.match(
    validateWeeklyIntervals([
      { weekday: 1, startMinutes: 12 * 60, endMinutes: 9 * 60 },
    ]) ?? "",
    /end time/
  );
});

pass("missing weekly schedule is not configured", () => {
  const result = evaluate({ schedules: [] });
  assert.equal(result.status, "not_configured");
  assert.equal(result.reasons[0]?.code, "no_weekly_schedule");
});

pass("effective dates keep historical schedules separate", () => {
  const result = evaluate({
    schedules: [
      {
        effectiveStart: "2026-01-01",
        effectiveEnd: "2026-12-20",
        intervals: [{ weekday: 1, startMinutes: 9 * 60, endMinutes: 12 * 60 }],
      },
      {
        effectiveStart: "2026-12-21",
        effectiveEnd: null,
        intervals: [],
      },
    ],
  });
  assert.equal(result.status, "unavailable");
});

pass("temporary unavailability takes precedence", () => {
  const result = evaluate({
    unavailability: [
      {
        category: "vacation",
        startsAt: 90,
        endsAt: 200,
      },
    ],
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.reasons.some((reason) => reason.code === "vacation"), true);
});

pass("sick leave and personal categories are reported", () => {
  const sick = evaluate({
    unavailability: [{ category: "sick_leave", startsAt: 90, endsAt: 200 }],
  });
  const personal = evaluate({
    unavailability: [{ category: "personal", startsAt: 90, endsAt: 200 }],
  });
  assert.equal(sick.reasons[0]?.label, "Sick leave");
  assert.equal(personal.reasons[0]?.label, "Personal unavailability");
});

pass("cancelled unavailability is ignored", () => {
  const result = evaluate({
    unavailability: [
      { category: "vacation", startsAt: 90, endsAt: 200, cancelled: true },
    ],
  });
  assert.equal(result.status, "available");
});

pass("adjacent sessions do not overlap", () => {
  assert.equal(rangesOverlap(16, 17, 17, 18), false);
  assert.equal(rangesOverlap(16, 17.5, 17, 18), true);
});

pass("overlapping training creates a conflict and keeps other reasons", () => {
  const result = evaluate({
    schedules: [],
    unavailability: [{ category: "personal", startsAt: 90, endsAt: 200 }],
    sessions: [
      {
        id: "session-2",
        startsAt: 120,
        endsAt: 180,
        effectiveCoachIds: ["coach-a"],
      },
    ],
  });
  assert.equal(result.status, "conflict");
  assert.deepEqual(
    result.reasons.map((reason) => reason.code),
    ["no_weekly_schedule", "personal", "overlapping_training_session"]
  );
});

pass("original coach is excluded from a substituted assignment", () => {
  const result = evaluate({
    sessions: [
      {
        id: "session-2",
        startsAt: 120,
        endsAt: 180,
        effectiveCoachIds: ["coach-c"],
      },
    ],
  });
  assert.equal(result.status, "available");
});

pass("club timezone formatting keeps a full-day end on the local date", () => {
  const start = formatClubDateTime("2026-12-21T23:00:00.000Z", "Europe/Zagreb", {
    fullDay: true,
  });
  const end = formatClubDateTime("2026-12-22T23:00:00.000Z", "Europe/Zagreb", {
    fullDay: true,
    end: true,
  });
  assert.match(start, /22/);
  assert.match(end, /22/);
  assert.doesNotMatch(end, /23/);
});

pass("club local date follows the club timezone across UTC midnight", () => {
  assert.equal(
    clubLocalDate("Europe/Zagreb", new Date("2026-12-28T23:30:00.000Z")),
    "2026-12-29"
  );
  assert.equal(
    clubLocalDate("UTC", new Date("2026-12-28T23:30:00.000Z")),
    "2026-12-28"
  );
});

pass("a midweek schedule change applies only from its effective date", () => {
  const schedules = [
    {
      effective_start: "2026-12-21",
      effective_end: "2026-12-22",
      superseded_at: null,
      intervals: [],
    },
    {
      effective_start: "2026-12-23",
      effective_end: null,
      superseded_at: null,
      intervals: [],
    },
  ];
  assert.equal(scheduleForDate(schedules, "2026-12-22")?.effective_start, "2026-12-21");
  assert.equal(scheduleForDate(schedules, "2026-12-23")?.effective_start, "2026-12-23");
});

pass("cross-midnight evaluation checks both local dates", () => {
  const result = evaluate({
    localStartDate: "2026-12-21",
    localEndDate: "2026-12-22",
    localStartMinutes: 23 * 60,
    localEndMinutes: 1 * 60,
    schedules: [
      {
        effectiveStart: "2026-01-01",
        effectiveEnd: null,
        intervals: [{ weekday: 1, startMinutes: 22 * 60, endMinutes: 24 * 60 }],
      },
    ],
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.reasons.some((reason) => reason.code === "unavailable_day"), true);
});
