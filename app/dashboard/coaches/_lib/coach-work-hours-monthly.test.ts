import assert from "node:assert/strict";

import { isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import {
  aggregateMonthlyWorkHours,
  currentMonthInTimeZone,
  formatMonthlyDecimalHours,
  formatMonthlyHours,
  parseMonthlyWorkFilters,
  reportingDate,
  type MonthlyWorkFilters,
  type MonthlyWorkSourceRecord,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const CLUB = "club-a";
const OTHER_CLUB = "club-b";

function record(
  partial: Partial<MonthlyWorkSourceRecord> &
    Pick<MonthlyWorkSourceRecord, "id" | "coachId" | "status" | "durationMinutes">
): MonthlyWorkSourceRecord {
  return {
    clubId: CLUB,
    coachName: partial.coachName ?? "Ana Coach",
    trainingSessionId: partial.trainingSessionId ?? `session-${partial.id}`,
    sessionLabel: partial.sessionLabel ?? "Session",
    groupName: partial.groupName ?? "SENIORKE A",
    sessionDate: partial.sessionDate ?? "2026-12-10",
    workDate: partial.workDate ?? "2026-12-10",
    startedAt: partial.startedAt ?? "2026-12-10T17:00:00.000Z",
    endedAt: partial.endedAt ?? "2026-12-10T18:00:00.000Z",
    approvedAt: partial.approvedAt ?? null,
    rejectedAt: partial.rejectedAt ?? null,
    rejectionReason: partial.rejectionReason ?? null,
    ...partial,
  };
}

const december: MonthlyWorkFilters = {
  year: 2026,
  month: 12,
  coachId: null,
  status: "all",
  page: 1,
};

pass("one coach with multiple sessions sums minutes", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({
        id: "1",
        coachId: "ana",
        status: "approved",
        durationMinutes: 90,
      }),
      record({
        id: "2",
        coachId: "ana",
        status: "approved",
        durationMinutes: 45,
        sessionDate: "2026-12-11",
      }),
    ],
    CLUB,
    december
  );
  assert.equal(overview.summary.approvedMinutes, 135);
  assert.equal(overview.coaches.length, 1);
  assert.equal(overview.coaches[0]?.recordCount, 2);
  assert.equal(formatMonthlyHours(135), "2 h 15 min");
  assert.equal(formatMonthlyDecimalHours(135), "2.25");
});

pass("multiple coaches stay on separate rows in name order", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({
        id: "z",
        coachId: "zora",
        coachName: "Zora Coach",
        status: "submitted",
        durationMinutes: 30,
      }),
      record({
        id: "a",
        coachId: "ana",
        coachName: "Ana Coach",
        status: "approved",
        durationMinutes: 60,
      }),
    ],
    CLUB,
    december
  );
  assert.deepEqual(
    overview.coaches.map((coach) => coach.coachName),
    ["Ana Coach", "Zora Coach"]
  );
  assert.equal(overview.summary.coachCount, 2);
  assert.equal(overview.summary.approvedMinutes, 60);
  assert.equal(overview.summary.submittedMinutes, 30);
  assert.equal(overview.summary.recordedMinutes, 90);
});

pass("approved submitted and rejected stay separate", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({ id: "a", coachId: "ana", status: "approved", durationMinutes: 60 }),
      record({ id: "s", coachId: "ana", status: "submitted", durationMinutes: 30 }),
      record({
        id: "r",
        coachId: "ana",
        status: "rejected",
        durationMinutes: 4,
        rejectionReason: "TEST RECORD – C4a production verification",
      }),
    ],
    CLUB,
    december
  );
  assert.equal(overview.summary.approvedMinutes, 60);
  assert.equal(overview.summary.submittedMinutes, 30);
  assert.equal(overview.summary.rejectedMinutes, 4);
  assert.equal(overview.summary.recordedMinutes, 94);
  assert.notEqual(overview.summary.approvedMinutes, overview.summary.recordedMinutes);
});

pass("rejected verification minutes never enter approved totals", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({
        id: "verify",
        coachId: "robert",
        coachName: "Robert Crevatini",
        status: "rejected",
        durationMinutes: 4,
        sessionDate: "2026-12-28",
        workDate: "2026-12-29",
        startedAt: "2026-12-29T02:34:31.931Z",
        endedAt: "2026-12-29T02:38:31.931Z",
        rejectionReason: "TEST RECORD – C4a production verification",
      }),
    ],
    CLUB,
    december
  );
  assert.equal(overview.summary.approvedMinutes, 0);
  assert.equal(overview.summary.rejectedMinutes, 4);
  assert.equal(overview.details[0]?.status, "rejected");
});

pass("empty month returns zero totals", () => {
  const overview = aggregateMonthlyWorkHours([], CLUB, december);
  assert.equal(overview.summary.recordedMinutes, 0);
  assert.equal(overview.summary.coachCount, 0);
  assert.equal(overview.details.length, 0);
});

pass("zero duration contributes zero minutes when present", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({ id: "zero", coachId: "ana", status: "approved", durationMinutes: 0 }),
    ],
    CLUB,
    december
  );
  assert.equal(overview.summary.approvedMinutes, 0);
  assert.equal(overview.summary.recordCount, 1);
});

pass("corrected duration uses the current stored minutes once", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({
        id: "corrected",
        coachId: "ana",
        status: "approved",
        durationMinutes: 50,
      }),
      record({
        id: "corrected",
        coachId: "ana",
        status: "approved",
        durationMinutes: 40,
      }),
    ],
    CLUB,
    december
  );
  assert.equal(overview.summary.approvedMinutes, 50);
  assert.equal(overview.summary.recordCount, 1);
});

pass("session date decides the reporting month across a day boundary", () => {
  const lateStart = record({
    id: "boundary",
    coachId: "ana",
    status: "rejected",
    durationMinutes: 4,
    sessionDate: "2026-12-28",
    workDate: "2026-12-29",
  });
  assert.equal(reportingDate(lateStart), "2026-12-28");
  const decemberOverview = aggregateMonthlyWorkHours([lateStart], CLUB, december);
  const januaryOverview = aggregateMonthlyWorkHours([lateStart], CLUB, {
    ...december,
    year: 2027,
    month: 1,
  });
  assert.equal(decemberOverview.summary.rejectedMinutes, 4);
  assert.equal(januaryOverview.summary.recordCount, 0);
});

pass("month end and next month start stay in their own months", () => {
  const records = [
    record({
      id: "end",
      coachId: "ana",
      status: "approved",
      durationMinutes: 20,
      sessionDate: "2026-12-31",
    }),
    record({
      id: "next",
      coachId: "ana",
      status: "approved",
      durationMinutes: 25,
      sessionDate: "2027-01-01",
    }),
  ];
  assert.equal(
    aggregateMonthlyWorkHours(records, CLUB, december).summary.approvedMinutes,
    20
  );
  assert.equal(
    aggregateMonthlyWorkHours(records, CLUB, {
      ...december,
      year: 2027,
      month: 1,
    }).summary.approvedMinutes,
    25
  );
});

pass("club timezone chooses the default month", () => {
  const instant = new Date("2026-12-31T23:30:00.000Z");
  assert.deepEqual(currentMonthInTimeZone("Europe/Zagreb", instant), {
    year: 2027,
    month: 1,
  });
  assert.deepEqual(currentMonthInTimeZone("America/New_York", instant), {
    year: 2026,
    month: 12,
  });
  const filters = parseMonthlyWorkFilters({}, "Europe/Zagreb", instant);
  assert.equal(filters.year, 2027);
  assert.equal(filters.month, 1);
  assert.equal(filters.coachId, null);
  assert.equal(filters.status, "all");
});

pass("coach month and status filters work together", () => {
  const records = [
    record({ id: "a1", coachId: "ana", status: "approved", durationMinutes: 60 }),
    record({ id: "a2", coachId: "ana", status: "submitted", durationMinutes: 15 }),
    record({
      id: "b1",
      coachId: "boris",
      coachName: "Boris Coach",
      status: "approved",
      durationMinutes: 40,
    }),
    record({
      id: "a3",
      coachId: "ana",
      status: "approved",
      durationMinutes: 10,
      sessionDate: "2026-11-30",
    }),
  ];
  const overview = aggregateMonthlyWorkHours(records, CLUB, {
    ...december,
    coachId: "ana",
    status: "approved",
  });
  assert.equal(overview.summary.approvedMinutes, 60);
  assert.equal(overview.summary.submittedMinutes, 0);
  assert.equal(overview.summary.recordedMinutes, 60);
  assert.equal(overview.summary.coachCount, 1);
  assert.equal(overview.detailTotal, 1);
  assert.equal(overview.details[0]?.id, "a1");
});

pass("summary coach rows and details share the same filter", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({ id: "a", coachId: "ana", status: "rejected", durationMinutes: 4 }),
      record({
        id: "b",
        coachId: "boris",
        coachName: "Boris Coach",
        status: "approved",
        durationMinutes: 60,
      }),
    ],
    CLUB,
    { ...december, status: "rejected" }
  );
  assert.equal(overview.summary.recordCount, overview.detailTotal);
  assert.equal(overview.coaches[0]?.recordCount, overview.detailTotal);
  assert.equal(overview.summary.rejectedMinutes, 4);
  assert.equal(overview.summary.approvedMinutes, 0);
});

pass("draft and open records are excluded", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({
        id: "draft",
        coachId: "ana",
        status: "draft",
        durationMinutes: null,
      }),
    ],
    CLUB,
    december
  );
  assert.equal(overview.summary.recordCount, 0);
});

pass("other clubs are excluded from totals", () => {
  const overview = aggregateMonthlyWorkHours(
    [
      record({
        id: "foreign",
        clubId: OTHER_CLUB,
        coachId: "ana",
        status: "approved",
        durationMinutes: 120,
      }),
    ],
    CLUB,
    december
  );
  assert.equal(overview.summary.approvedMinutes, 0);
});

pass("manager access includes owner admin and owner plus coach", () => {
  assert.equal(isClubManagerProfile({ role: "owner", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "member", is_owner: false }), false);
});
