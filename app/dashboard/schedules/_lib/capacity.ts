/**
 * Pure Location/weekday peak concurrent athlete calculation.
 *
 * Intervals are half-open [start, end). At equal boundary times, END events
 * are processed before START events so adjacent slots do not overlap.
 *
 * Occupancy counts unique active Member IDs across simultaneous Groups at the
 * same Location/weekday. No DB / Supabase / browser APIs.
 */

export type CapacityStatus =
  | "no-limit"
  | "within"
  | "at-limit"
  | "exceeded";

export type CapacityIntervalInput = {
  scheduleId: string;
  groupId: string;
  startTime: string;
  endTime: string;
};

export type CapacityPeakInterval = {
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
};

export type CapacityComputationInput = {
  recommendedMax: number | null;
  intervals: CapacityIntervalInput[];
  /** Group → unique active Member IDs (caller filters inactive Members). */
  groupMembers: ReadonlyMap<string, ReadonlySet<number>>;
};

export type CapacityComputationResult = {
  peakAthletes: number;
  recommendedMax: number | null;
  status: CapacityStatus;
  exceeded: boolean;
  peakIntervals: CapacityPeakInterval[];
  contributingScheduleIds: string[];
  contributingGroupIds: string[];
};

type BoundaryEvent = {
  minutes: number;
  kind: "end" | "start";
  scheduleId: string;
  groupId: string;
};

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

/** Convert HH:MM or HH:MM:SS to minutes from midnight. Returns null if invalid. */
export function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] ? Number(match[3]) : 0;

  if (
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null;
  }

  return hours * 60 + minutes;
}

export function minutesToTime(totalMinutes: number): string {
  const normalized = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${pad2(hours)}:${pad2(minutes)}`;
}

function uniqueSorted(values: Iterable<string>) {
  return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b));
}

function countActiveAthletes(
  activeGroupIds: Iterable<string>,
  groupMembers: ReadonlyMap<string, ReadonlySet<number>>
) {
  const members = new Set<number>();

  Array.from(activeGroupIds).forEach((groupId) => {
    const ids = groupMembers.get(groupId);
    if (!ids) {
      return;
    }

    Array.from(ids).forEach((memberId) => {
      members.add(memberId);
    });
  });

  return members.size;
}

function compareBoundaryEvents(a: BoundaryEvent, b: BoundaryEvent) {
  if (a.minutes !== b.minutes) {
    return a.minutes - b.minutes;
  }

  // Process END before START at the same wall-clock time (half-open).
  if (a.kind !== b.kind) {
    return a.kind === "end" ? -1 : 1;
  }

  const scheduleCompare = a.scheduleId.localeCompare(b.scheduleId);
  if (scheduleCompare !== 0) {
    return scheduleCompare;
  }

  return a.groupId.localeCompare(b.groupId);
}

function statusForPeak(
  peakAthletes: number,
  recommendedMax: number | null
): CapacityStatus {
  if (recommendedMax == null) {
    return "no-limit";
  }

  if (peakAthletes > recommendedMax) {
    return "exceeded";
  }

  if (peakAthletes === recommendedMax) {
    return "at-limit";
  }

  return "within";
}

/**
 * Compute peak unique active athletes for one Location/weekday bucket.
 * Caller must pass only active Schedules for that bucket.
 */
export function computeLocationDayCapacity(
  input: CapacityComputationInput
): CapacityComputationResult {
  const recommendedMax =
    input.recommendedMax == null ||
    !Number.isFinite(input.recommendedMax) ||
    input.recommendedMax <= 0
      ? null
      : Math.floor(input.recommendedMax);

  const events: BoundaryEvent[] = [];
  const validScheduleIds = new Set<string>();

  for (const interval of input.intervals) {
    const startMinutes = timeToMinutes(interval.startTime);
    const endMinutes = timeToMinutes(interval.endTime);

    if (
      startMinutes == null ||
      endMinutes == null ||
      endMinutes <= startMinutes
    ) {
      continue;
    }

    validScheduleIds.add(interval.scheduleId);
    events.push({
      minutes: startMinutes,
      kind: "start",
      scheduleId: interval.scheduleId,
      groupId: interval.groupId,
    });
    events.push({
      minutes: endMinutes,
      kind: "end",
      scheduleId: interval.scheduleId,
      groupId: interval.groupId,
    });
  }

  if (events.length === 0) {
    return {
      peakAthletes: 0,
      recommendedMax,
      status: statusForPeak(0, recommendedMax),
      exceeded: false,
      peakIntervals: [],
      contributingScheduleIds: [],
      contributingGroupIds: [],
    };
  }

  events.sort(compareBoundaryEvents);

  const activeSchedules = new Map<string, string>();
  let peakAthletes = 0;
  let peakScheduleIds = new Set<string>();
  let peakGroupIds = new Set<string>();
  const peakIntervals: CapacityPeakInterval[] = [];

  let cursor: number | null = null;
  let segmentStart: number | null = null;
  let i = 0;

  while (i < events.length) {
    const boundaryMinutes = events[i].minutes;

    if (cursor != null && segmentStart != null && boundaryMinutes > segmentStart) {
      const count = countActiveAthletes(
        activeSchedules.values(),
        input.groupMembers
      );

      if (count > peakAthletes) {
        peakAthletes = count;
        peakScheduleIds = new Set(Array.from(activeSchedules.keys()));
        peakGroupIds = new Set(Array.from(activeSchedules.values()));
        peakIntervals.length = 0;
        peakIntervals.push({
          startTime: minutesToTime(segmentStart),
          endTime: minutesToTime(boundaryMinutes),
          startMinutes: segmentStart,
          endMinutes: boundaryMinutes,
        });
      } else if (count === peakAthletes && count > 0) {
        peakIntervals.push({
          startTime: minutesToTime(segmentStart),
          endTime: minutesToTime(boundaryMinutes),
          startMinutes: segmentStart,
          endMinutes: boundaryMinutes,
        });
        Array.from(activeSchedules.keys()).forEach((scheduleId) => {
          peakScheduleIds.add(scheduleId);
        });
        Array.from(activeSchedules.values()).forEach((groupId) => {
          peakGroupIds.add(groupId);
        });
      }
    }

    while (i < events.length && events[i].minutes === boundaryMinutes) {
      const event = events[i];
      if (event.kind === "end") {
        activeSchedules.delete(event.scheduleId);
      } else {
        activeSchedules.set(event.scheduleId, event.groupId);
      }
      i += 1;
    }

    cursor = boundaryMinutes;
    segmentStart = activeSchedules.size > 0 ? boundaryMinutes : null;
  }

  // Collapse contiguous equal-peak segments for cleaner output.
  const collapsed: CapacityPeakInterval[] = [];
  for (const interval of peakIntervals) {
    const previous = collapsed[collapsed.length - 1];
    if (
      previous &&
      previous.endMinutes === interval.startMinutes &&
      previous.endTime === interval.startTime
    ) {
      previous.endMinutes = interval.endMinutes;
      previous.endTime = interval.endTime;
      continue;
    }
    collapsed.push({ ...interval });
  }

  const status = statusForPeak(peakAthletes, recommendedMax);

  return {
    peakAthletes,
    recommendedMax,
    status,
    exceeded: status === "exceeded",
    peakIntervals: collapsed,
    contributingScheduleIds: uniqueSorted(peakScheduleIds),
    contributingGroupIds: uniqueSorted(peakGroupIds),
  };
}

export function capacityStatusLabel(result: CapacityComputationResult): string {
  switch (result.status) {
    case "no-limit":
      return "No recommended limit set";
    case "within":
      return "Within recommended capacity";
    case "at-limit":
      return "At recommended capacity";
    case "exceeded":
      return `Recommended capacity exceeded: ${result.peakAthletes} / ${result.recommendedMax} athletes`;
  }
}
