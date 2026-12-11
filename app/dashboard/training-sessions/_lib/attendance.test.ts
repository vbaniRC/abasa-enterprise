/**
 * Deterministic Attendance Foundation helpers.
 * Run: npx --yes tsx app/dashboard/training-sessions/_lib/attendance.test.ts
 */

import assert from "node:assert/strict";

import {
  buildAttendanceSavePayload,
  computeAttendanceCounts,
  formatAttendanceCountsLabel,
  mapSaveAttendanceRpcResult,
  statusForMember,
  validateAttendancePayload,
} from "./attendance";

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

test("empty roster yields zero counters", () => {
  const counts = computeAttendanceCounts([], []);
  assert.deepEqual(counts, {
    present: 0,
    absent: 0,
    justified: 0,
    unmarked: 0,
    roster_count: 0,
  });
});

test("one rostered member unmarked when no row", () => {
  const counts = computeAttendanceCounts([10], []);
  assert.equal(counts.unmarked, 1);
  assert.equal(statusForMember(10, []), "unmarked");
});

test("multiple rostered members with mixed statuses", () => {
  const counts = computeAttendanceCounts(
    [1, 2, 3],
    [
      { member_id: 1, status: "present" },
      { member_id: 2, status: "absent" },
      { member_id: 3, status: "justified" },
    ]
  );
  assert.deepEqual(counts, {
    present: 1,
    absent: 1,
    justified: 1,
    unmarked: 0,
    roster_count: 3,
  });
  assert.equal(
    counts.present + counts.absent + counts.justified + counts.unmarked,
    counts.roster_count
  );
});

test("unmarked equals no row", () => {
  assert.equal(statusForMember(99, [{ member_id: 1, status: "present" }]), "unmarked");
});

test("present/absent/justified counts", () => {
  const counts = computeAttendanceCounts(
    [1, 2, 3, 4],
    [
      { member_id: 1, status: "present" },
      { member_id: 2, status: "present" },
      { member_id: 3, status: "absent" },
    ]
  );
  assert.equal(counts.present, 2);
  assert.equal(counts.absent, 1);
  assert.equal(counts.justified, 0);
  assert.equal(counts.unmarked, 1);
});

test("total count invariant holds with off-roster noise ignored", () => {
  const counts = computeAttendanceCounts(
    [1, 2],
    [
      { member_id: 1, status: "present" },
      { member_id: 999, status: "absent" },
    ]
  );
  assert.equal(
    counts.present + counts.absent + counts.justified + counts.unmarked,
    2
  );
});

test("duplicate member payload rejected", () => {
  const result = validateAttendancePayload(
    [
      { member_id: 1, status: "present" },
      { member_id: 1, status: "absent" },
    ],
    [1]
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "duplicate_member");
  }
});

test("invalid status rejected", () => {
  const result = validateAttendancePayload(
    [{ member_id: 1, status: "late" }],
    [1]
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "invalid_status");
  }
});

test("unrostered member rejected", () => {
  const result = validateAttendancePayload(
    [{ member_id: 2, status: "present" }],
    [1]
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "not_on_roster");
  }
});

test("cross-club member treated as unrostered when not on frozen roster", () => {
  const result = validateAttendancePayload(
    [{ member_id: 55, status: "present" }],
    [1, 2, 3]
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "not_on_roster");
  }
});

test("disallowed recorder fields rejected", () => {
  const result = validateAttendancePayload(
    [
      {
        member_id: 1,
        status: "present",
        recorded_by_profile_id: "x",
      },
    ],
    [1]
  );
  assert.equal(result.ok, false);
});

test("build payload omits unchanged marks", () => {
  const payload = buildAttendanceSavePayload({
    rosterMemberIds: [1, 2],
    saved: [{ member_id: 1, status: "present" }],
    pending: { 1: "present", 2: "absent" },
  });
  assert.deepEqual(payload, [{ member_id: 2, status: "absent" }]);
});

test("build payload clears to unmarked", () => {
  const payload = buildAttendanceSavePayload({
    rosterMemberIds: [1],
    saved: [{ member_id: 1, status: "justified" }],
    pending: { 1: "unmarked" },
  });
  assert.deepEqual(payload, [{ member_id: 1, status: "clear" }]);
});

test("repeated identical save payload is empty", () => {
  const payload = buildAttendanceSavePayload({
    rosterMemberIds: [1],
    saved: [{ member_id: 1, status: "present" }],
    pending: { 1: "present" },
  });
  assert.deepEqual(payload, []);
});

test("correction changes existing mark in payload", () => {
  const payload = buildAttendanceSavePayload({
    rosterMemberIds: [1],
    saved: [{ member_id: 1, status: "absent" }],
    pending: { 1: "present" },
  });
  assert.deepEqual(payload, [{ member_id: 1, status: "present" }]);
});

test("map RPC success includes counters", () => {
  const mapped = mapSaveAttendanceRpcResult({
    data: {
      ok: true,
      roster_count: 3,
      present: 1,
      absent: 1,
      justified: 1,
      unmarked: 0,
    },
    error: null,
  });
  assert.equal(mapped.ok, true);
  assert.equal(mapped.counts?.roster_count, 3);
});

test("map RPC forbidden message preserved", () => {
  const mapped = mapSaveAttendanceRpcResult({
    data: {
      ok: false,
      code: "forbidden",
      message: "You do not have permission to record attendance for this training session.",
    },
    error: null,
  });
  assert.equal(mapped.ok, false);
  assert.match(mapped.message, /permission/i);
});

test("map RPC cancelled / unprepared codes", () => {
  const cancelled = mapSaveAttendanceRpcResult({
    data: {
      ok: false,
      code: "cancelled",
      message: "Attendance cannot be changed for a cancelled training session.",
    },
    error: null,
  });
  assert.equal(cancelled.ok, false);

  const unprepared = mapSaveAttendanceRpcResult({
    data: {
      ok: false,
      code: "roster_unprepared",
      message: "Prepare the training session roster before recording Attendance.",
    },
    error: null,
  });
  assert.equal(unprepared.ok, false);
});

test("format counts label", () => {
  assert.equal(
    formatAttendanceCountsLabel({
      present: 1,
      absent: 1,
      justified: 1,
      unmarked: 0,
      roster_count: 3,
    }),
    "Present 1 · Absent 1 · Justified 1 · Unmarked 0"
  );
});

test("helpers do not encode coach write access or legacy attendance writes", () => {
  const blob = [
    validateAttendancePayload.toString(),
    buildAttendanceSavePayload.toString(),
    mapSaveAttendanceRpcResult.toString(),
  ].join("\n");
  assert(!blob.includes("legacy attendance"));
  assert(!blob.includes("coach_id ="));
});

console.log("Attendance helper tests complete.");
