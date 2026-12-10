/**
 * Deterministic capacity helper fixtures.
 * Run: npx --yes tsx app/dashboard/schedules/_lib/capacity.test.ts
 */

import {
  capacityStatusLabel,
  computeLocationDayCapacity,
  minutesToTime,
  timeToMinutes,
} from "./capacity";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function setOf(...ids: number[]) {
  return new Set(ids);
}

function mapOf(entries: Array<[string, Set<number>]>) {
  return new Map(entries);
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

test("timeToMinutes accepts HH:MM and HH:MM:SS", () => {
  assert(timeToMinutes("18:00") === 18 * 60, "18:00");
  assert(timeToMinutes("18:00:00") === 18 * 60, "18:00:00");
  assert(timeToMinutes("19:30") === 19 * 60 + 30, "19:30");
  assert(timeToMinutes("24:00") === null, "reject 24:00");
  assert(timeToMinutes("bad") === null, "reject bad");
  assert(minutesToTime(18 * 60 + 30) === "18:30", "minutesToTime");
});

test("1. no recommended limit", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: null,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf(1, 2, 3)]]),
  });
  assert(result.status === "no-limit", "status");
  assert(result.peakAthletes === 3, "peak");
  assert(result.exceeded === false, "exceeded");
  assert(
    capacityStatusLabel(result) === "No recommended limit set",
    "label"
  );
});

test("2. no Schedules", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [],
    groupMembers: mapOf([]),
  });
  assert(result.peakAthletes === 0, "peak");
  assert(result.status === "within", "status");
  assert(result.peakIntervals.length === 0, "intervals");
});

test("3. one Schedule / one Group", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "18:00:00",
        endTime: "21:00:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf(1, 2, 3, 4, 5)]]),
  });
  assert(result.peakAthletes === 5, "peak");
  assert(result.status === "within", "status");
  assert(result.peakIntervals[0]?.startTime === "18:00", "start");
  assert(result.peakIntervals[0]?.endTime === "21:00", "end");
});

test("4. A same slot no shared → peak 22", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "sa",
        groupId: "ga",
        startTime: "18:00",
        endTime: "20:00",
      },
      {
        scheduleId: "sb",
        groupId: "gb",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([
      ["ga", setOf(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)],
      ["gb", setOf(11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22)],
    ]),
  });
  assert(result.peakAthletes === 22, "peak 22");
  assert(result.contributingGroupIds.sort().join() === "ga,gb", "groups");
});

test("5. B partial overlap shared Members → peak 20", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "sa",
        groupId: "ga",
        startTime: "18:00",
        endTime: "20:00",
      },
      {
        scheduleId: "sb",
        groupId: "gb",
        startTime: "19:00",
        endTime: "21:00",
      },
    ],
    groupMembers: mapOf([
      ["ga", setOf(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)],
      ["gb", setOf(9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20)],
    ]),
  });
  assert(result.peakAthletes === 20, "peak 20 not 22");
  assert(result.peakIntervals.length === 1, "one peak interval");
  assert(result.peakIntervals[0]?.startTime === "19:00", "peak start");
  assert(result.peakIntervals[0]?.endTime === "20:00", "peak end");
});

test("6. C adjacent non-overlap → peak 12", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "sa",
        groupId: "ga",
        startTime: "18:00",
        endTime: "19:00",
      },
      {
        scheduleId: "sb",
        groupId: "gb",
        startTime: "19:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([
      ["ga", setOf(1, 2, 3, 4, 5, 6, 7, 8, 9, 10)],
      ["gb", setOf(11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22)],
    ]),
  });
  assert(result.peakAthletes === 12, "peak 12 not 22");
});

test("7. shared Member counted once", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "sa",
        groupId: "ga",
        startTime: "18:00",
        endTime: "20:00",
      },
      {
        scheduleId: "sb",
        groupId: "gb",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([
      ["ga", setOf(1, 2, 3)],
      ["gb", setOf(3, 4)],
    ]),
  });
  assert(result.peakAthletes === 4, "union 4");
});

test("8. inactive Schedule excluded by caller (empty intervals)", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [],
    groupMembers: mapOf([["ga", setOf(1, 2, 3)]]),
  });
  assert(result.peakAthletes === 0, "inactive excluded");
});

test("9. inactive Member absent from map", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "sa",
        groupId: "ga",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([["ga", setOf(1, 2)]]),
  });
  assert(result.peakAthletes === 2, "only active in map");
});

test("10–12. below / at / above limit", () => {
  const below = computeLocationDayCapacity({
    recommendedMax: 10,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "18:00",
        endTime: "19:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf(1, 2, 3)]]),
  });
  assert(below.status === "within", "within");

  const at = computeLocationDayCapacity({
    recommendedMax: 3,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "18:00",
        endTime: "19:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf(1, 2, 3)]]),
  });
  assert(at.status === "at-limit", "at-limit");
  assert(
    capacityStatusLabel(at) === "At recommended capacity",
    "at label"
  );

  const over = computeLocationDayCapacity({
    recommendedMax: 2,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "18:00",
        endTime: "19:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf(1, 2, 3)]]),
  });
  assert(over.status === "exceeded", "exceeded");
  assert(over.exceeded === true, "exceeded flag");
  assert(
    capacityStatusLabel(over) ===
      "Recommended capacity exceeded: 3 / 2 athletes",
    "over label"
  );
});

test("13. multiple separate equal peaks", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "09:00",
        endTime: "10:00",
      },
      {
        scheduleId: "s2",
        groupId: "g2",
        startTime: "14:00",
        endTime: "15:00",
      },
    ],
    groupMembers: mapOf([
      ["g1", setOf(1, 2, 3)],
      ["g2", setOf(4, 5, 6)],
    ]),
  });
  assert(result.peakAthletes === 3, "peak");
  assert(result.peakIntervals.length === 2, "two peaks");
});

test("14. equal-time end/start boundary", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "18:00",
        endTime: "19:00",
      },
      {
        scheduleId: "s2",
        groupId: "g2",
        startTime: "19:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([
      ["g1", setOf(1)],
      ["g2", setOf(2, 3)],
    ]),
  });
  assert(result.peakAthletes === 2, "no double count at boundary");
});

test("15. multiple Locations isolated by caller buckets", () => {
  const arena = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "sa",
        groupId: "ga",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([["ga", setOf(1, 2, 3)]]),
  });
  const lucko = computeLocationDayCapacity({
    recommendedMax: 15,
    intervals: [
      {
        scheduleId: "sb",
        groupId: "gb",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([["gb", setOf(4, 5)]]),
  });
  assert(arena.peakAthletes === 3, "arena");
  assert(lucko.peakAthletes === 2, "lucko");
});

test("16. multiple weekdays isolated by caller buckets", () => {
  const monday = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "sm",
        groupId: "g1",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf(1, 2)]]),
  });
  const tuesday = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "st",
        groupId: "g1",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf(1, 2, 3, 4)]]),
  });
  assert(monday.peakAthletes === 2, "mon");
  assert(tuesday.peakAthletes === 4, "tue");
});

test("17. empty Group membership", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "18:00",
        endTime: "19:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf()]]),
  });
  assert(result.peakAthletes === 0, "empty");
});

test("18. duplicate Member IDs in set already unique", () => {
  const members = setOf(1, 1, 2, 2, 3);
  assert(members.size === 3, "set dedupe");
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "s1",
        groupId: "g1",
        startTime: "18:00",
        endTime: "19:00",
      },
    ],
    groupMembers: mapOf([["g1", members]]),
  });
  assert(result.peakAthletes === 3, "peak");
});

test("19. malformed / reversed intervals skipped", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "bad",
        groupId: "g1",
        startTime: "20:00",
        endTime: "18:00",
      },
      {
        scheduleId: "bad2",
        groupId: "g1",
        startTime: "xx",
        endTime: "19:00",
      },
      {
        scheduleId: "ok",
        groupId: "g1",
        startTime: "18:00",
        endTime: "19:00",
      },
    ],
    groupMembers: mapOf([["g1", setOf(1, 2)]]),
  });
  assert(result.peakAthletes === 2, "only valid interval");
  assert(result.contributingScheduleIds.join() === "ok", "ok only");
});

test("20. deterministic contributing id ordering", () => {
  const result = computeLocationDayCapacity({
    recommendedMax: 40,
    intervals: [
      {
        scheduleId: "zb",
        groupId: "gb",
        startTime: "18:00",
        endTime: "20:00",
      },
      {
        scheduleId: "aa",
        groupId: "ga",
        startTime: "18:00",
        endTime: "20:00",
      },
    ],
    groupMembers: mapOf([
      ["ga", setOf(1)],
      ["gb", setOf(2)],
    ]),
  });
  assert(
    result.contributingScheduleIds.join() === "aa,zb",
    "sorted schedules"
  );
  assert(result.contributingGroupIds.join() === "ga,gb", "sorted groups");
});

console.log(`\n${passed} capacity fixture tests passed.`);
