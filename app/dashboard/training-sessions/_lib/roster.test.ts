/**
 * Deterministic Session Roster Foundation helpers.
 * Run: npx --yes tsx app/dashboard/training-sessions/_lib/roster.test.ts
 */

import {
  formatRosterCountLabel,
  mapPrepareRosterRpcResult,
  selectEligibleRosterMemberIds,
} from "./roster";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

let passed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const clubA = "11111111-1111-1111-1111-111111111111";
const clubB = "22222222-2222-2222-2222-222222222222";
const groupA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const groupB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

test("zero-member roster yields empty eligible ids", () => {
  const ids = selectEligibleRosterMemberIds(
    [],
    [{ id: 1, club_id: clubA, active: true }],
    { group_id: groupA, club_id: clubA }
  );
  assert(ids.length === 0, "expected zero eligible members");
});

test("one active same-club group member is included", () => {
  const ids = selectEligibleRosterMemberIds(
    [{ member_id: 7, group_id: groupA }],
    [{ id: 7, club_id: clubA, active: true }],
    { group_id: groupA, club_id: clubA }
  );
  assert(ids.length === 1 && ids[0] === 7, "expected member 7");
});

test("multiple active members are included and sorted", () => {
  const ids = selectEligibleRosterMemberIds(
    [
      { member_id: 3, group_id: groupA },
      { member_id: 1, group_id: groupA },
      { member_id: 2, group_id: groupA },
    ],
    [
      { id: 1, club_id: clubA, active: true },
      { id: 2, club_id: clubA, active: true },
      { id: 3, club_id: clubA, active: true },
    ],
    { group_id: groupA, club_id: clubA }
  );
  assert(
    ids.join(",") === "1,2,3",
    `expected sorted 1,2,3 got ${ids.join(",")}`
  );
});

test("inactive member is excluded", () => {
  const ids = selectEligibleRosterMemberIds(
    [
      { member_id: 1, group_id: groupA },
      { member_id: 2, group_id: groupA },
    ],
    [
      { id: 1, club_id: clubA, active: true },
      { id: 2, club_id: clubA, active: false },
    ],
    { group_id: groupA, club_id: clubA }
  );
  assert(ids.join(",") === "1", "inactive member must be excluded");
});

test("duplicate assignments are deduplicated", () => {
  const ids = selectEligibleRosterMemberIds(
    [
      { member_id: 5, group_id: groupA },
      { member_id: 5, group_id: groupA },
    ],
    [{ id: 5, club_id: clubA, active: true }],
    { group_id: groupA, club_id: clubA }
  );
  assert(ids.length === 1 && ids[0] === 5, "expected single deduped id");
});

test("foreign-club member is excluded", () => {
  const ids = selectEligibleRosterMemberIds(
    [{ member_id: 9, group_id: groupA }],
    [{ id: 9, club_id: clubB, active: true }],
    { group_id: groupA, club_id: clubA }
  );
  assert(ids.length === 0, "foreign club member must be excluded");
});

test("other-group assignment is excluded", () => {
  const ids = selectEligibleRosterMemberIds(
    [{ member_id: 4, group_id: groupB }],
    [{ id: 4, club_id: clubA, active: true }],
    { group_id: groupA, club_id: clubA }
  );
  assert(ids.length === 0, "other group assignment must be excluded");
});

test("already prepared rpc payload is rejected safely", () => {
  const result = mapPrepareRosterRpcResult({
    data: {
      ok: false,
      code: "already_prepared",
      message: "This training session roster has already been prepared.",
    },
    error: null,
  });
  assert(result.ok === false, "must not succeed");
  assert(
    result.message ===
      "This training session roster has already been prepared.",
    "expected already-prepared copy"
  );
});

test("cancelled rpc payload is rejected safely", () => {
  const result = mapPrepareRosterRpcResult({
    data: {
      ok: false,
      code: "cancelled",
      message: "A roster cannot be prepared for a cancelled training session.",
    },
    error: null,
  });
  assert(
    result.message ===
      "A roster cannot be prepared for a cancelled training session.",
    "expected cancelled copy"
  );
});

test("cross-club not_found is mapped without leaking internals", () => {
  const result = mapPrepareRosterRpcResult({
    data: { ok: false, code: "not_found" },
    error: null,
  });
  assert(result.message === "Training session not found.", "safe not-found");
});

test("success payload exposes count and prepared timestamp", () => {
  const result = mapPrepareRosterRpcResult({
    data: {
      ok: true,
      roster_count: 0,
      prepared_at: "2026-12-10T18:00:00.000Z",
    },
    error: null,
  });
  assert(result.ok === true, "expected success");
  assert(result.rosterCount === 0, "zero-member count must be preserved");
  assert(
    result.preparedAt === "2026-12-10T18:00:00.000Z",
    "prepared timestamp must pass through"
  );
});

test("raised already_prepared exception maps to safe copy", () => {
  const result = mapPrepareRosterRpcResult({
    data: null,
    error: {
      code: "P0001",
      message: "already_prepared",
      hint: "This training session roster has already been prepared.",
    },
  });
  assert(
    result.message ===
      "This training session roster has already been prepared.",
    "exception path must map safely"
  );
});

test("roster count label uses exact frozen wording", () => {
  assert(
    formatRosterCountLabel(0) === "Roster: 0 athletes",
    "zero wording"
  );
  assert(
    formatRosterCountLabel(4) === "Roster: 4 athletes",
    "non-zero wording"
  );
});

test("no attendance semantics are encoded in helper outputs", () => {
  const result = mapPrepareRosterRpcResult({
    data: { ok: true, roster_count: 2, prepared_at: "2026-12-10T18:00:00.000Z" },
    error: null,
  });
  const blob = JSON.stringify(result).toLowerCase();
  assert(!blob.includes("attendance"), "helpers must not mention attendance");
  assert(!blob.includes("present"), "helpers must not invent attendance status");
});

console.log(`\n${passed} tests passed`);
