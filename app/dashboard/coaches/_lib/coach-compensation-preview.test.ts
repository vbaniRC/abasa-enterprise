import assert from "node:assert/strict";

import { isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import {
  calculateCoachCompensationPreview,
  calculateMonthlyCompensationPreview,
  compensationPreviewDetailHref,
  compensationPreviewHref,
  daysInCalendarMonth,
  parseCompensationPreviewDetailPage,
  paginateCompensationPreviewDetail,
  parseCompensationPreviewFilters,
  roundHalfAwayFromZero,
  type CompensationPreviewAgreement,
  type CompensationPreviewCoach,
  type CompensationPreviewFilters,
  type CompensationPreviewSession,
  type CompensationPreviewWorkRecord,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const CLUB = "club-a";
const OTHER_CLUB = "club-b";
const COACH = "coach-1";

const coach: CompensationPreviewCoach = {
  id: COACH,
  clubId: CLUB,
  name: "Ana Coach",
};

function agreement(
  partial: Partial<CompensationPreviewAgreement> &
    Pick<CompensationPreviewAgreement, "id" | "model">
): CompensationPreviewAgreement {
  return {
    clubId: CLUB,
    coachId: COACH,
    currency: "EUR",
    monthlyAmountMinor: null,
    hourlyRateMinor: null,
    perTrainingRateMinor: null,
    effectiveStart: "2026-03-01",
    effectiveEnd: null,
    voidedAt: null,
    ...partial,
  };
}

function session(
  partial: Partial<CompensationPreviewSession> & Pick<CompensationPreviewSession, "id">
): CompensationPreviewSession {
  return {
    clubId: CLUB,
    sessionDate: "2026-03-10",
    status: "scheduled",
    cancelledAt: null,
    label: partial.id,
    ...partial,
  };
}

function record(
  partial: Partial<CompensationPreviewWorkRecord> &
    Pick<CompensationPreviewWorkRecord, "id" | "status" | "durationMinutes">
): CompensationPreviewWorkRecord {
  return {
    clubId: CLUB,
    coachId: COACH,
    trainingSessionId: partial.trainingSessionId ?? `session-${partial.id}`,
    workType: partial.workType ?? "TRAINING",
    sessionDate: partial.sessionDate ?? "2026-03-10",
    workDate: partial.workDate ?? "2026-03-10",
    sessionLabel: partial.sessionLabel ?? "Session",
    ...partial,
  };
}

function preview(input: {
  year?: number;
  month?: number;
  agreements?: CompensationPreviewAgreement[];
  records?: CompensationPreviewWorkRecord[];
  sessions?: CompensationPreviewSession[];
  coach?: CompensationPreviewCoach;
}) {
  return calculateCoachCompensationPreview({
    clubId: CLUB,
    year: input.year ?? 2026,
    month: input.month ?? 3,
    coach: input.coach ?? coach,
    agreements: input.agreements ?? [],
    records: input.records ?? [],
    sessions: input.sessions ?? [],
  });
}

const filters = (
  partial: Partial<CompensationPreviewFilters> = {}
): CompensationPreviewFilters => ({
  year: 2026,
  month: 3,
  coachId: null,
  status: "all",
  page: 1,
  ...partial,
});

pass("half away from zero rounding is deterministic", () => {
  assert.equal(roundHalfAwayFromZero(BigInt(1), BigInt(2)), BigInt(1));
  assert.equal(roundHalfAwayFromZero(BigInt(1), BigInt(3)), BigInt(0));
  assert.equal(roundHalfAwayFromZero(BigInt(2), BigInt(3)), BigInt(1));
  assert.equal(roundHalfAwayFromZero(BigInt(30), BigInt(60)), BigInt(1));
  assert.equal(roundHalfAwayFromZero(BigInt(29), BigInt(60)), BigInt(0));
});

pass("fixed monthly pays the full month amount", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "fixed_monthly",
        monthlyAmountMinor: 50000,
      }),
    ],
  });
  assert.equal(result.status, "calculated");
  assert.equal(result.fixedMinor, 50000);
  assert.equal(result.totalMinor, 50000);
  assert.equal(result.approvedMinutes, 0);
});

pass("fixed monthly prorates a partial month by calendar days", () => {
  const result = preview({
    month: 4,
    agreements: [
      agreement({
        id: "a1",
        model: "fixed_monthly",
        monthlyAmountMinor: 60000,
        effectiveStart: "2026-04-01",
        effectiveEnd: "2026-04-15",
      }),
    ],
  });
  assert.equal(daysInCalendarMonth(2026, 4), 30);
  assert.equal(result.fixedSegments[0]?.coveredDays, 15);
  assert.equal(result.fixedMinor, 30000);
  assert.equal(result.status, "missing_agreement_coverage");

  const overview = calculateMonthlyCompensationPreview({
    clubId: CLUB,
    coaches: [coach],
    agreements: [
      agreement({
        id: "a1",
        model: "fixed_monthly",
        monthlyAmountMinor: 60000,
        effectiveStart: "2026-04-01",
        effectiveEnd: "2026-04-15",
      }),
    ],
    records: [],
    sessions: [],
    filters: filters({ month: 4 }),
  });
  assert.equal(overview.summary.reviewCount, 1);
  assert.equal(overview.summary.totalsByCurrency[0]?.totalMinor, 30000);
});

pass("fixed monthly handles a mid-month start", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "fixed_monthly",
        monthlyAmountMinor: 31000,
        effectiveStart: "2026-03-17",
      }),
    ],
  });
  assert.equal(result.fixedSegments[0]?.coveredDays, 15);
  assert.equal(result.fixedMinor, 15000);
  assert.equal(result.status, "missing_agreement_coverage");
});

pass("fixed monthly splits multiple agreement versions without overlap", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "fixed_monthly",
        monthlyAmountMinor: 31000,
        effectiveStart: "2026-03-01",
        effectiveEnd: "2026-03-10",
      }),
      agreement({
        id: "a2",
        model: "fixed_monthly",
        monthlyAmountMinor: 62000,
        effectiveStart: "2026-03-11",
      }),
    ],
  });
  assert.equal(result.status, "calculated");
  assert.equal(result.fixedSegments.length, 2);
  assert.equal(result.fixedSegments[0]?.amountMinor, 10000);
  assert.equal(result.fixedSegments[1]?.amountMinor, 42000);
  assert.equal(result.fixedMinor, 52000);
});

pass("February and leap years use actual calendar days", () => {
  assert.equal(daysInCalendarMonth(2026, 2), 28);
  assert.equal(daysInCalendarMonth(2024, 2), 29);
  const leap = preview({
    year: 2024,
    month: 2,
    agreements: [
      agreement({
        id: "a1",
        model: "fixed_monthly",
        monthlyAmountMinor: 29000,
        effectiveStart: "2024-02-01",
        effectiveEnd: "2024-02-14",
      }),
    ],
  });
  assert.equal(leap.fixedSegments[0]?.daysInMonth, 29);
  assert.equal(leap.fixedMinor, 14000);
});

pass("missing fixed coverage is not treated as a zero agreement", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "fixed_monthly",
        monthlyAmountMinor: 31000,
        effectiveStart: "2026-03-01",
        effectiveEnd: "2026-03-15",
      }),
    ],
  });
  assert.equal(result.status, "missing_agreement_coverage");
  assert.notEqual(result.totalMinor, 0);
  assert.equal(result.uncoveredDays.length, 16);
});

pass("hourly uses approved minutes and the applicable rate", () => {
  const result = preview({
    agreements: [
      agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000 }),
    ],
    records: [
      record({ id: "r1", status: "approved", durationMinutes: 90 }),
    ],
    sessions: [session({ id: "session-r1" })],
  });
  assert.equal(result.status, "calculated");
  assert.equal(result.approvedMinutes, 90);
  assert.equal(result.hourlyMinor, 3000);
  assert.equal(result.totalMinor, 3000);
});

pass("hourly excludes submitted rejected draft and open records", () => {
  const result = preview({
    agreements: [
      agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000 }),
    ],
    records: [
      record({ id: "r1", status: "approved", durationMinutes: 60 }),
      record({ id: "r2", status: "submitted", durationMinutes: 60 }),
      record({
        id: "r3",
        status: "rejected",
        durationMinutes: 4,
        sessionLabel: "SENIORKE A",
      }),
      record({ id: "r4", status: "draft", durationMinutes: null }),
    ],
    sessions: [
      session({ id: "session-r1" }),
      session({ id: "session-r2" }),
      session({ id: "session-r3" }),
      session({ id: "session-r4" }),
    ],
  });
  assert.equal(result.approvedMinutes, 60);
  assert.equal(result.hourlyMinor, 2000);
  assert.equal(result.usedRecords.length, 1);
});

pass("hourly uses the corrected duration and historical rate", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "hourly",
        hourlyRateMinor: 1000,
        effectiveStart: "2026-03-01",
        effectiveEnd: "2026-03-15",
      }),
      agreement({
        id: "a2",
        model: "hourly",
        hourlyRateMinor: 2000,
        effectiveStart: "2026-03-16",
      }),
    ],
    records: [
      record({
        id: "r1",
        status: "approved",
        durationMinutes: 45,
        sessionDate: "2026-03-10",
      }),
      record({
        id: "r2",
        status: "approved",
        durationMinutes: 45,
        sessionDate: "2026-03-20",
        trainingSessionId: "session-r2",
      }),
    ],
    sessions: [
      session({ id: "session-r1", sessionDate: "2026-03-10" }),
      session({ id: "session-r2", sessionDate: "2026-03-20" }),
    ],
  });
  assert.equal(result.hourlySegments.length, 2);
  assert.equal(result.hourlyMinor, 750 + 1500);
});

pass("hourly zero approved minutes is a valid zero", () => {
  const result = preview({
    agreements: [
      agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000 }),
    ],
  });
  assert.equal(result.status, "no_eligible_approved_work");
  assert.equal(result.hourlyMinor, 0);
  assert.equal(result.totalMinor, 0);
});

pass("hourly rounds once per rate segment", () => {
  const result = preview({
    agreements: [
      agreement({ id: "a1", model: "hourly", hourlyRateMinor: 1 }),
    ],
    records: [
      record({ id: "r1", status: "approved", durationMinutes: 20 }),
      record({
        id: "r2",
        status: "approved",
        durationMinutes: 10,
        trainingSessionId: "session-r2",
      }),
    ],
    sessions: [session({ id: "session-r1" }), session({ id: "session-r2" })],
  });
  assert.equal(result.hourlySegments[0]?.unroundedNumerator, "30/60");
  assert.equal(result.hourlyMinor, 1);
});

pass("duplicate work record ids are not counted twice", () => {
  const duplicate = record({ id: "r1", status: "approved", durationMinutes: 60 });
  const result = preview({
    agreements: [
      agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000 }),
    ],
    records: [duplicate, duplicate],
    sessions: [session({ id: "session-r1" })],
  });
  assert.equal(result.approvedMinutes, 60);
  assert.equal(result.hourlyMinor, 2000);
});

pass("per training counts one approved session", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "per_training",
        perTrainingRateMinor: 1500,
      }),
    ],
    records: [record({ id: "r1", status: "approved", durationMinutes: 60 })],
    sessions: [session({ id: "session-r1" })],
  });
  assert.equal(result.status, "calculated");
  assert.equal(result.eligibleSessionCount, 1);
  assert.equal(result.perTrainingMinor, 1500);
});

pass("per training counts multiple approved sessions", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "per_training",
        perTrainingRateMinor: 1500,
      }),
    ],
    records: [
      record({ id: "r1", status: "approved", durationMinutes: 60 }),
      record({
        id: "r2",
        status: "approved",
        durationMinutes: 60,
        trainingSessionId: "session-r2",
      }),
    ],
    sessions: [session({ id: "session-r1" }), session({ id: "session-r2" })],
  });
  assert.equal(result.eligibleSessionCount, 2);
  assert.equal(result.perTrainingMinor, 3000);
});

pass("duplicate approved records for one session count once and require review", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "combined",
        hourlyRateMinor: 2000,
        perTrainingRateMinor: 1500,
      }),
    ],
    records: [
      record({
        id: "r1",
        status: "approved",
        durationMinutes: 60,
        trainingSessionId: "shared",
      }),
      record({
        id: "r2",
        status: "approved",
        durationMinutes: 30,
        trainingSessionId: "shared",
      }),
    ],
    sessions: [session({ id: "shared" })],
  });
  assert.equal(result.status, "review_required");
  assert.equal(result.eligibleSessionCount, 1);
  assert.equal(result.approvedMinutes, 60);
  assert.equal(result.hourlyMinor, 2000);
  assert.equal(result.perTrainingMinor, 1500);
});

pass("per training excludes rejected submitted and cancelled sessions", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "per_training",
        perTrainingRateMinor: 1500,
      }),
    ],
    records: [
      record({ id: "r1", status: "approved", durationMinutes: 60 }),
      record({
        id: "r2",
        status: "rejected",
        durationMinutes: 60,
        trainingSessionId: "session-r2",
      }),
      record({
        id: "r3",
        status: "submitted",
        durationMinutes: 60,
        trainingSessionId: "session-r3",
      }),
      record({
        id: "r4",
        status: "approved",
        durationMinutes: 60,
        trainingSessionId: "session-r4",
      }),
    ],
    sessions: [
      session({ id: "session-r1" }),
      session({ id: "session-r2" }),
      session({ id: "session-r3" }),
      session({
        id: "session-r4",
        status: "cancelled",
        cancelledAt: "2026-03-10T12:00:00.000Z",
      }),
    ],
  });
  assert.equal(result.eligibleSessionCount, 1);
  assert.equal(result.perTrainingMinor, 1500);
});

pass("per training uses the historical rate on the session date", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "per_training",
        perTrainingRateMinor: 1000,
        effectiveEnd: "2026-03-15",
      }),
      agreement({
        id: "a2",
        model: "per_training",
        perTrainingRateMinor: 2500,
        effectiveStart: "2026-03-16",
      }),
    ],
    records: [
      record({
        id: "r1",
        status: "approved",
        durationMinutes: 60,
        sessionDate: "2026-03-10",
      }),
      record({
        id: "r2",
        status: "approved",
        durationMinutes: 60,
        sessionDate: "2026-03-20",
        trainingSessionId: "session-r2",
      }),
    ],
    sessions: [
      session({ id: "session-r1", sessionDate: "2026-03-10" }),
      session({ id: "session-r2", sessionDate: "2026-03-20" }),
    ],
  });
  assert.equal(result.perTrainingMinor, 3500);
});

pass("cross-club records and agreements are ignored", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "hourly",
        hourlyRateMinor: 2000,
        clubId: OTHER_CLUB,
      }),
    ],
    records: [
      record({
        id: "r1",
        status: "approved",
        durationMinutes: 60,
        clubId: OTHER_CLUB,
      }),
    ],
    sessions: [session({ id: "session-r1", clubId: OTHER_CLUB })],
  });
  assert.equal(result.status, "no_agreement");
  assert.equal(result.totalMinor, null);
});

pass("combined models add enabled components independently", () => {
  const records = [
    record({ id: "r1", status: "approved", durationMinutes: 60 }),
    record({
      id: "r2",
      status: "approved",
      durationMinutes: 60,
      trainingSessionId: "session-r2",
    }),
    record({
      id: "r3",
      status: "approved",
      durationMinutes: 60,
      trainingSessionId: "session-r3",
    }),
    record({
      id: "r4",
      status: "approved",
      durationMinutes: 60,
      trainingSessionId: "session-r4",
    }),
  ];
  const sessions = records.map((item) =>
    session({ id: item.trainingSessionId ?? item.id })
  );

  const fixedHourly = preview({
    agreements: [
      agreement({
        id: "fh",
        model: "combined",
        monthlyAmountMinor: 30000,
        hourlyRateMinor: 2000,
      }),
    ],
    records: records.slice(0, 1).map((item) => ({ ...item, durationMinutes: 600 })),
    sessions,
  });
  assert.equal(fixedHourly.fixedMinor, 30000);
  assert.equal(fixedHourly.hourlyMinor, 20000);
  assert.equal(fixedHourly.totalMinor, 50000);

  const fixedTraining = preview({
    agreements: [
      agreement({
        id: "ft",
        model: "combined",
        monthlyAmountMinor: 30000,
        perTrainingRateMinor: 1500,
      }),
    ],
    records,
    sessions,
  });
  assert.equal(fixedTraining.totalMinor, 36000);

  const hourlyTraining = preview({
    agreements: [
      agreement({
        id: "ht",
        model: "combined",
        hourlyRateMinor: 2000,
        perTrainingRateMinor: 1500,
      }),
    ],
    records: records.map((item) => ({ ...item, durationMinutes: 150 })),
    sessions,
  });
  assert.equal(hourlyTraining.hourlyMinor, 20000);
  assert.equal(hourlyTraining.perTrainingMinor, 6000);
  assert.equal(hourlyTraining.totalMinor, 26000);

  const all = preview({
    agreements: [
      agreement({
        id: "all",
        model: "combined",
        monthlyAmountMinor: 30000,
        hourlyRateMinor: 2000,
        perTrainingRateMinor: 1500,
      }),
    ],
    records: records.map((item) => ({ ...item, durationMinutes: 150 })),
    sessions,
  });
  assert.equal(all.fixedMinor, 30000);
  assert.equal(all.hourlyMinor, 20000);
  assert.equal(all.perTrainingMinor, 6000);
  assert.equal(all.totalMinor, 56000);
});

pass("voided scheduled expired and overlapping agreements are handled", () => {
  const voided = preview({
    agreements: [
      agreement({
        id: "voided",
        model: "fixed_monthly",
        monthlyAmountMinor: 50000,
        voidedAt: "2026-02-01T00:00:00.000Z",
      }),
    ],
  });
  assert.equal(voided.status, "no_agreement");

  const scheduled = preview({
    agreements: [
      agreement({
        id: "future",
        model: "fixed_monthly",
        monthlyAmountMinor: 50000,
        effectiveStart: "2026-04-01",
      }),
    ],
  });
  assert.equal(scheduled.status, "no_agreement");

  const expired = preview({
    agreements: [
      agreement({
        id: "old",
        model: "fixed_monthly",
        monthlyAmountMinor: 50000,
        effectiveStart: "2026-01-01",
        effectiveEnd: "2026-02-28",
      }),
    ],
  });
  assert.equal(expired.status, "no_agreement");

  const active = preview({
    agreements: [
      agreement({
        id: "active",
        model: "fixed_monthly",
        monthlyAmountMinor: 50000,
      }),
    ],
  });
  assert.equal(active.status, "calculated");

  const overlap = preview({
    agreements: [
      agreement({
        id: "one",
        model: "fixed_monthly",
        monthlyAmountMinor: 50000,
      }),
      agreement({
        id: "two",
        model: "fixed_monthly",
        monthlyAmountMinor: 40000,
        effectiveStart: "2026-03-10",
      }),
    ],
  });
  assert.equal(overlap.status, "configuration_conflict");
  assert.equal(overlap.totalMinor, null);
});

pass("currency conflicts are not summed", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "eur",
        model: "fixed_monthly",
        monthlyAmountMinor: 31000,
        currency: "EUR",
        effectiveEnd: "2026-03-15",
      }),
      agreement({
        id: "usd",
        model: "fixed_monthly",
        monthlyAmountMinor: 31000,
        currency: "USD",
        effectiveStart: "2026-03-16",
      }),
    ],
  });
  assert.equal(result.status, "configuration_conflict");
  assert.equal(result.totalMinor, null);
  assert.equal(result.currency, null);
});

pass("the rejected four-minute verification record contributes zero", () => {
  const result = preview({
    agreements: [
      agreement({
        id: "a1",
        model: "combined",
        monthlyAmountMinor: 30000,
        hourlyRateMinor: 2000,
        perTrainingRateMinor: 1500,
      }),
    ],
    records: [
      record({
        id: "c4a-verification",
        status: "rejected",
        durationMinutes: 4,
        sessionLabel: "SENIORKE A",
        trainingSessionId: "seniorke-a",
      }),
    ],
    sessions: [session({ id: "seniorke-a", label: "SENIORKE A" })],
  });
  assert.equal(result.approvedMinutes, 0);
  assert.equal(result.eligibleSessionCount, 0);
  assert.equal(result.hourlyMinor, 0);
  assert.equal(result.perTrainingMinor, 0);
  assert.equal(result.fixedMinor, 30000);
  assert.equal(result.totalMinor, 30000);
});

pass("manager roles are allowed and coach-only or member roles are denied", () => {
  assert.equal(isClubManagerProfile({ role: "owner", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
  assert.equal(isClubManagerProfile({ role: "owner", is_owner: false }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "member", is_owner: false }), false);
});

pass("summary totals stay complete beyond pagination boundaries", () => {
  const coaches: CompensationPreviewCoach[] = [];
  const agreements: CompensationPreviewAgreement[] = [];
  const records: CompensationPreviewWorkRecord[] = [];
  const sessions: CompensationPreviewSession[] = [];

  for (let index = 0; index < 60; index += 1) {
    const coachId = `coach-${String(index).padStart(3, "0")}`;
    coaches.push({
      id: coachId,
      clubId: CLUB,
      name: `Coach ${String(index).padStart(3, "0")}`,
    });
    agreements.push(
      agreement({
        id: `agr-${index}`,
        coachId,
        model: "hourly",
        hourlyRateMinor: 6000,
      })
    );
  }

  for (let index = 0; index < 1001; index += 1) {
    const coachId =
      index < 60
        ? `coach-${String(index).padStart(3, "0")}`
        : "coach-000";
    const sessionId = `session-${index}`;
    sessions.push(session({ id: sessionId, sessionDate: "2026-03-10" }));
    records.push(
      record({
        id: `record-${index}`,
        coachId,
        status: "approved",
        durationMinutes: 60,
        trainingSessionId: sessionId,
      })
    );
  }

  const overview = calculateMonthlyCompensationPreview({
    clubId: CLUB,
    coaches,
    agreements,
    records,
    sessions,
    filters: filters({ page: 2 }),
  });

  assert.equal(overview.coachTotal, 60);
  assert.equal(overview.coaches.length, 10);
  assert.equal(overview.summary.coachCount, 60);
  assert.equal(overview.summary.calculatedCount, 60);
  assert.equal(overview.summary.approvedMinutes, 1001 * 60);
  assert.equal(overview.summary.totalsByCurrency[0]?.totalMinor, 1001 * 6000);

  const detail = paginateCompensationPreviewDetail(
    calculateCoachCompensationPreview({
      clubId: CLUB,
      year: 2026,
      month: 3,
      coach: coaches[0],
      agreements,
      records,
      sessions,
    }),
    filters({ page: 2 })
  );
  assert.ok(detail.recordTotal > 50);
  assert.equal(detail.records.length, 50);
  assert.equal(detail.filters.page, 2);
});

pass("detail links keep the selected month and overview filters", () => {
  const selected = filters({
    year: 2026,
    month: 3,
    coachId: COACH,
    status: "missing_agreement_coverage",
    page: 2,
  });
  const detailHref = compensationPreviewDetailHref(COACH, selected, 3);
  assert.match(detailHref, /year=2026/);
  assert.match(detailHref, /month=3/);
  assert.match(detailHref, /coach=coach-1/);
  assert.match(detailHref, /status=missing_agreement_coverage/);
  assert.match(detailHref, /page=2/);
  assert.match(detailHref, /detailPage=3/);
  assert.equal(parseCompensationPreviewDetailPage("3"), 3);
  assert.equal(parseCompensationPreviewDetailPage(undefined), 1);
  assert.equal(
    compensationPreviewHref(selected),
    "/dashboard/coaches/compensation/monthly?year=2026&month=3&coach=coach-1&status=missing_agreement_coverage&page=2"
  );
});

pass("preview filters default to the club-local current month", () => {
  const parsed = parseCompensationPreviewFilters(
    {},
    "Europe/Zagreb",
    new Date("2026-12-29T10:00:00.000Z")
  );
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.month, 12);
  assert.equal(parsed.coachId, null);
  assert.equal(parsed.status, "all");
});
