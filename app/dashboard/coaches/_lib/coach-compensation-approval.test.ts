import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import {
  approvalIsSelfApproval,
  compensationCalculationCanonical,
  draftMatchesFreshCalculation,
  evaluateDraftEligibility,
  parseCompensationApprovalFilters,
  summarizeCompensationApproval,
} from "@/app/dashboard/coaches/_lib/coach-compensation-approval";
import type {
  CompensationPreviewAgreement,
  CompensationPreviewCoach,
  CompensationPreviewSession,
  CompensationPreviewWorkRecord,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const CLUB = "club-a";
const coach: CompensationPreviewCoach = {
  id: "coach-1",
  clubId: CLUB,
  name: "Ana Coach",
};

function agreement(
  partial: Partial<CompensationPreviewAgreement> &
    Pick<CompensationPreviewAgreement, "id" | "model">
): CompensationPreviewAgreement {
  return {
    clubId: CLUB,
    coachId: coach.id,
    currency: "EUR",
    monthlyAmountMinor: null,
    hourlyRateMinor: null,
    perTrainingRateMinor: null,
    effectiveStart: "2026-01-01",
    effectiveEnd: null,
    voidedAt: null,
    ...partial,
  };
}

function record(
  partial: Partial<CompensationPreviewWorkRecord> & Pick<CompensationPreviewWorkRecord, "id">
): CompensationPreviewWorkRecord {
  return {
    clubId: CLUB,
    coachId: coach.id,
    trainingSessionId: null,
    workType: "OTHER",
    sessionDate: null,
    workDate: "2026-03-10",
    durationMinutes: 60,
    status: "approved",
    sessionLabel: null,
    ...partial,
  };
}

function eligible(input: {
  agreements: CompensationPreviewAgreement[];
  records?: CompensationPreviewWorkRecord[];
  sessions?: CompensationPreviewSession[];
}) {
  return evaluateDraftEligibility({
    clubId: CLUB,
    year: 2026,
    month: 3,
    timeZone: "Europe/Zagreb",
    coach,
    agreements: input.agreements,
    records: input.records ?? [],
    sessions: input.sessions ?? [],
    calculatedAt: "2026-03-31T12:00:00.000Z",
  });
}

pass("fixed monthly draft uses the C5b amount", () => {
  const result = eligible({
    agreements: [agreement({ id: "a1", model: "fixed_monthly", monthlyAmountMinor: 31000 })],
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.snapshot.totalMinor, 31000);
    assert.equal(result.snapshot.engine, "c5b-monthly-compensation-preview");
    assert.equal(result.snapshot.roundingPolicy, "half-away-from-zero");
  }
});

pass("hourly draft uses approved minutes only", () => {
  const result = eligible({
    agreements: [agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000 })],
    records: [
      record({ id: "r1", durationMinutes: 90 }),
      record({ id: "r2", status: "rejected", durationMinutes: 4 }),
      record({ id: "r3", status: "submitted", durationMinutes: 30 }),
    ],
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.snapshot.totalMinor, 3000);
    assert.deepEqual(result.snapshot.approvedWorkRecordIds, ["r1"]);
  }
});

pass("per training counts an approved eligible session once", () => {
  const session: CompensationPreviewSession = {
    id: "s1",
    clubId: CLUB,
    sessionDate: "2026-03-12",
    status: "scheduled",
    cancelledAt: null,
    label: "Session",
  };
  const result = eligible({
    agreements: [agreement({ id: "a1", model: "per_training", perTrainingRateMinor: 1500 })],
    sessions: [session],
    records: [
      record({
        id: "r1",
        workType: "TRAINING",
        trainingSessionId: "s1",
        sessionDate: "2026-03-12",
        workDate: "2026-03-12",
      }),
    ],
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.snapshot.totalMinor, 1500);
    assert.deepEqual(result.snapshot.eligibleSessionIds, ["s1"]);
  }
});

pass("combined draft sums independent components", () => {
  const result = eligible({
    agreements: [
      agreement({
        id: "a1",
        model: "combined",
        monthlyAmountMinor: 31000,
        hourlyRateMinor: 2000,
      }),
    ],
    records: [record({ id: "r1", durationMinutes: 60 })],
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.snapshot.totalMinor, 33000);
});

pass("missing agreement, coverage, and conflicts cannot become drafts", () => {
  assert.equal(eligible({ agreements: [] }).ok, false);
  const partial = eligible({
    agreements: [
      agreement({
        id: "a1",
        model: "fixed_monthly",
        monthlyAmountMinor: 31000,
        effectiveStart: "2026-03-10",
      }),
    ],
  });
  assert.equal(partial.ok, false);
  const conflict = eligible({
    agreements: [
      agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000, currency: "EUR" }),
      agreement({
        id: "a2",
        model: "hourly",
        hourlyRateMinor: 2500,
        currency: "USD",
        effectiveStart: "2026-03-01",
      }),
    ],
  });
  assert.equal(conflict.ok, false);
});

pass("rejected four-minute verification record never enters the draft", () => {
  const result = eligible({
    agreements: [agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000 })],
    records: [
      record({
        id: "rejected-4",
        status: "rejected",
        durationMinutes: 4,
        workType: "TRAINING",
        trainingSessionId: "seniorke",
        sessionDate: "2026-03-04",
        workDate: "2026-03-04",
      }),
    ],
    sessions: [
      {
        id: "seniorke",
        clubId: CLUB,
        sessionDate: "2026-03-04",
        status: "scheduled",
        cancelledAt: null,
        label: "SENIORKE A",
      },
    ],
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.snapshot.totalMinor, 0);
    assert.equal(result.snapshot.approvedWorkRecordIds.includes("rejected-4"), false);
    assert.equal(result.snapshot.eligibleSessionIds.includes("seniorke"), false);
  }
});

pass("fingerprint changes when an approved record is corrected", () => {
  const agreements = [agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000 })];
  const before = createHash("sha256").update(compensationCalculationCanonical({
    clubId: CLUB,
    coachId: coach.id,
    year: 2026,
    month: 3,
    timeZone: "Europe/Zagreb",
    agreements,
    records: [record({ id: "r1", durationMinutes: 60 })],
    sessions: [],
  })).digest("hex");
  const after = createHash("sha256").update(compensationCalculationCanonical({
    clubId: CLUB,
    coachId: coach.id,
    year: 2026,
    month: 3,
    timeZone: "Europe/Zagreb",
    agreements,
    records: [record({ id: "r1", durationMinutes: 45 })],
    sessions: [],
  })).digest("hex");
  assert.notEqual(before, after);
  const fresh = eligible({
    agreements,
    records: [record({ id: "r1", durationMinutes: 45 })],
  });
  assert.equal(draftMatchesFreshCalculation(before, 2000, fresh), false);
});

pass("agreement change makes a stored draft stale", () => {
  const original = eligible({
    agreements: [agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2000 })],
    records: [record({ id: "r1", durationMinutes: 60 })],
  });
  const changed = eligible({
    agreements: [agreement({ id: "a1", model: "hourly", hourlyRateMinor: 2500 })],
    records: [record({ id: "r1", durationMinutes: 60 })],
  });
  assert.equal(original.ok, true);
  if (original.ok) {
    assert.equal(
      draftMatchesFreshCalculation(original.fingerprint, original.snapshot.totalMinor, changed),
      false
    );
  }
});

pass("self-approval uses the beneficiary profile, not a client coach id", () => {
  assert.equal(approvalIsSelfApproval("owner-coach", "owner-coach"), true);
  assert.equal(approvalIsSelfApproval("admin", "owner-coach"), false);
  assert.equal(approvalIsSelfApproval("owner", null), false);
});

pass("summary totals cover the full filtered set and keep currencies separate", () => {
  const summary = summarizeCompensationApproval([
    { status: "draft", currency: "EUR", draftMinor: 1000, approvedMinor: null },
    { status: "approved", currency: "EUR", draftMinor: null, approvedMinor: 2000 },
    { status: "approved", currency: "USD", draftMinor: null, approvedMinor: 500 },
    { status: "none", currency: null, draftMinor: null, approvedMinor: null },
  ]);
  assert.equal(summary.coachCount, 4);
  assert.equal(summary.draftCount, 1);
  assert.equal(summary.approvedCount, 2);
  assert.deepEqual(summary.approvedTotalsByCurrency, [
    { currency: "EUR", totalMinor: 2000 },
    { currency: "USD", totalMinor: 500 },
  ]);
});

pass("more than 1000 work records stay inside one fingerprint", () => {
  const records = Array.from({ length: 1001 }, (_, index) =>
    record({
      id: `r-${String(index).padStart(4, "0")}`,
      durationMinutes: 10,
      workDate: "2026-03-02",
    })
  );
  const fingerprint = createHash("sha256").update(compensationCalculationCanonical({
    clubId: CLUB,
    coachId: coach.id,
    year: 2026,
    month: 3,
    timeZone: "Europe/Zagreb",
    agreements: [agreement({ id: "a1", model: "hourly", hourlyRateMinor: 600 })],
    records,
    sessions: [],
  })).digest("hex");
  assert.equal(fingerprint.length, 64);
  const result = eligible({
    agreements: [agreement({ id: "a1", model: "hourly", hourlyRateMinor: 600 })],
    records,
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.snapshot.approvedWorkRecordIds.length, 1001);
});

pass("approval filters default to the club-local month", () => {
  const filters = parseCompensationApprovalFilters({}, "Europe/Zagreb", new Date("2026-03-15T12:00:00Z"));
  assert.equal(filters.year, 2026);
  assert.equal(filters.month, 3);
  assert.equal(filters.status, "all");
});

pass("manager roles match the existing compensation gate", () => {
  assert.equal(isClubManagerProfile({ role: "owner", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "admin", is_owner: false }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: true }), true);
  assert.equal(isClubManagerProfile({ role: "coach", is_owner: false }), false);
  assert.equal(isClubManagerProfile({ role: "member", is_owner: false }), false);
});
