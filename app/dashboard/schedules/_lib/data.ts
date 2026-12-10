import "server-only";

import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import {
  computeLocationDayCapacity,
  type CapacityComputationResult,
} from "@/app/dashboard/schedules/_lib/capacity";
import {
  parseScheduleStatus,
  parseScheduleWeekday,
  type ScheduleStatusFilter,
} from "@/app/dashboard/schedules/_lib/filterUrl";
import { formatScheduleTime } from "@/app/dashboard/schedules/_lib/time";
import type {
  LocationDayCapacitySummary,
  ScheduleDaySection,
  ScheduleDetail,
  ScheduleFilterOptions,
  ScheduleGroupOption,
  ScheduleListItem,
  ScheduleLocationOption,
  ScheduleProgramOption,
  SchedulesListResult,
  Weekday,
} from "@/app/dashboard/schedules/_lib/types";
import { isWeekday, WEEKDAY_OPTIONS } from "@/app/dashboard/schedules/_lib/weekday";

const scheduleIdSchema = z.string().uuid();

type ScheduleGroupEmbed = {
  id: string;
  name: string;
  program_id: string | null;
  programs:
    | { id: string; name: string }
    | { id: string; name: string }[]
    | null;
};

type ScheduleLocationEmbed = {
  id: string;
  name: string;
  active: boolean;
  recommended_max_athletes: number | null;
};

type ScheduleJoinedRow = {
  id: string;
  club_id: string;
  group_id: string;
  location_id: string;
  weekday: number;
  start_time: string;
  end_time: string;
  active: boolean;
  notes: string | null;
  coach_id: string | null;
  created_at: string | null;
  groups: ScheduleGroupEmbed | ScheduleGroupEmbed[] | null;
  locations: ScheduleLocationEmbed | ScheduleLocationEmbed[] | null;
};

export type SchedulesListQuery = {
  location?: string;
  program?: string;
  group?: string;
  weekday?: string;
  status?: string;
};

const scheduleSelect = `
  id,
  club_id,
  group_id,
  location_id,
  weekday,
  start_time,
  end_time,
  active,
  notes,
  coach_id,
  created_at,
  groups (
    id,
    name,
    program_id,
    programs (
      id,
      name
    )
  ),
  locations (
    id,
    name,
    active,
    recommended_max_athletes
  )
`;

function asSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null;
  }

  return Array.isArray(value) ? value[0] ?? null : value;
}

function toWeekday(value: number): Weekday {
  if (!isWeekday(value)) {
    throw new Error("Invalid weekday on schedule row.");
  }

  return value;
}

function mapBaseFields(row: ScheduleJoinedRow) {
  const group = asSingle(row.groups);
  const location = asSingle(row.locations);
  const program = asSingle(group?.programs ?? null);

  return {
    id: row.id,
    weekday: toWeekday(row.weekday),
    start_time: formatScheduleTime(row.start_time),
    end_time: formatScheduleTime(row.end_time),
    active: row.active,
    notes: row.notes ?? null,
    group_id: row.group_id,
    group_name: group?.name ?? "Unknown group",
    program_id: group?.program_id ?? program?.id ?? null,
    program_name: program?.name ?? null,
    location_id: row.location_id,
    location_name: location?.name ?? "Unknown location",
    location_active: location?.active ?? true,
    recommended_max_athletes: location?.recommended_max_athletes ?? null,
  };
}

function sortSchedules(items: ScheduleListItem[]) {
  return [...items].sort((a, b) => {
    if (a.active !== b.active) {
      return a.active ? -1 : 1;
    }

    if (a.weekday !== b.weekday) {
      return a.weekday - b.weekday;
    }

    const timeCompare = a.start_time.localeCompare(b.start_time);
    if (timeCompare !== 0) {
      return timeCompare;
    }

    const groupCompare = a.group_name.localeCompare(b.group_name);
    if (groupCompare !== 0) {
      return groupCompare;
    }

    return a.location_name.localeCompare(b.location_name);
  });
}

/** PostgREST silently caps unpaged selects; page until a short page. */
const QUERY_PAGE_SIZE = 1000;
const IN_QUERY_CHUNK = 200;

async function fetchAllPages<T>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{
    data: T[] | null;
    error: { message?: string } | null;
  }>
): Promise<{ data: T[] | null; error: { message?: string } | null }> {
  const rows: T[] = [];
  let from = 0;

  for (;;) {
    const { data, error } = await fetchPage(from, from + QUERY_PAGE_SIZE - 1);

    if (error) {
      return { data: null, error };
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length < QUERY_PAGE_SIZE) {
      return { data: rows, error: null };
    }

    from += QUERY_PAGE_SIZE;
  }
}

async function loadActiveGroupMembers(
  supabase: Awaited<ReturnType<typeof requireUserClubId>>["supabase"],
  clubId: string,
  groupIds: string[]
): Promise<{
  groupMembers: Map<string, Set<number>>;
  unavailable: boolean;
}> {
  const uniqueGroupIds = Array.from(new Set(groupIds)).filter(Boolean);
  const groupMembers = new Map<string, Set<number>>();

  for (const groupId of uniqueGroupIds) {
    groupMembers.set(groupId, new Set());
  }

  if (uniqueGroupIds.length === 0) {
    return { groupMembers, unavailable: false };
  }

  const membershipRows: { member_id: number | null; group_id: string | null }[] =
    [];

  for (let i = 0; i < uniqueGroupIds.length; i += IN_QUERY_CHUNK) {
    const groupChunk = uniqueGroupIds.slice(i, i + IN_QUERY_CHUNK);
    const { data: memberships, error: membershipsError } = await fetchAllPages<
      { member_id: number | null; group_id: string | null }
    >((from, to) =>
      supabase
        .from("members_groups")
        .select("member_id, group_id")
        .in("group_id", groupChunk)
        .range(from, to)
    );

    if (membershipsError) {
      return { groupMembers, unavailable: true };
    }

    membershipRows.push(...(memberships ?? []));
  }

  const memberIds = Array.from(
    new Set(
      membershipRows
        .map((row) => row.member_id)
        .filter((id): id is number => typeof id === "number")
    )
  );

  if (memberIds.length === 0) {
    return { groupMembers, unavailable: false };
  }

  const activeMemberIds = new Set<number>();

  for (let i = 0; i < memberIds.length; i += IN_QUERY_CHUNK) {
    const memberChunk = memberIds.slice(i, i + IN_QUERY_CHUNK);
    const { data: members, error: membersError } = await fetchAllPages<{
      id: number;
    }>((from, to) =>
      supabase
        .from("members")
        .select("id")
        .in("id", memberChunk)
        .eq("club_id", clubId)
        .eq("active", true)
        .range(from, to)
    );

    if (membersError) {
      return { groupMembers, unavailable: true };
    }

    for (const member of members ?? []) {
      activeMemberIds.add(member.id);
    }
  }

  for (const row of membershipRows) {
    if (
      typeof row.member_id !== "number" ||
      !activeMemberIds.has(row.member_id) ||
      !row.group_id
    ) {
      continue;
    }

    const set = groupMembers.get(row.group_id) ?? new Set<number>();
    set.add(row.member_id);
    groupMembers.set(row.group_id, set);
  }

  return { groupMembers, unavailable: false };
}

function computeBucketCapacity(args: {
  locationId: string;
  locationName: string;
  locationActive: boolean;
  recommendedMax: number | null;
  weekday: Weekday;
  activeSchedules: ScheduleJoinedRow[];
  groupMembers: Map<string, Set<number>>;
}): LocationDayCapacitySummary {
  const capacity = computeLocationDayCapacity({
    recommendedMax: args.recommendedMax,
    intervals: args.activeSchedules.map((schedule) => ({
      scheduleId: schedule.id,
      groupId: schedule.group_id,
      startTime: formatScheduleTime(schedule.start_time),
      endTime: formatScheduleTime(schedule.end_time),
    })),
    groupMembers: args.groupMembers,
  });

  return {
    location_id: args.locationId,
    location_name: args.locationName,
    location_active: args.locationActive,
    weekday: args.weekday,
    capacity,
  };
}

function buildDaySections(
  schedules: ScheduleListItem[],
  capacityByBucket: Map<string, LocationDayCapacitySummary>,
  capacityUnavailable: boolean
): ScheduleDaySection[] {
  const byDay = new Map<Weekday, ScheduleListItem[]>();

  for (const schedule of schedules) {
    const list = byDay.get(schedule.weekday) ?? [];
    list.push(schedule);
    byDay.set(schedule.weekday, list);
  }

  return WEEKDAY_OPTIONS.filter((day) => byDay.has(day.value)).map((day) => {
    const daySchedules = byDay.get(day.value) ?? [];
    const locationIds = Array.from(
      new Set(daySchedules.map((schedule) => schedule.location_id))
    );

    const capacitySummaries = capacityUnavailable
      ? []
      : locationIds
          .map((locationId) => capacityByBucket.get(`${locationId}:${day.value}`))
          .filter((summary): summary is LocationDayCapacitySummary =>
            Boolean(summary)
          )
          .sort((a, b) => a.location_name.localeCompare(b.location_name));

    return {
      weekday: day.value,
      schedules: daySchedules,
      capacitySummaries,
    };
  });
}

export function isValidScheduleId(scheduleId: string) {
  return scheduleIdSchema.safeParse(scheduleId).success;
}

export async function getScheduleFilterOptions(): Promise<{
  clubId: string | null;
  options: ScheduleFilterOptions;
}> {
  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return {
      clubId: null,
      options: { locations: [], programs: [], groups: [] },
    };
  }

  const [
    { data: locations, error: locationsError },
    { data: programs, error: programsError },
    { data: groups, error: groupsError },
  ] = await Promise.all([
    supabase
      .from("locations")
      .select("id, name, active")
      .eq("club_id", clubId)
      .order("active", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("programs")
      .select("id, name")
      .eq("club_id", clubId)
      .order("name", { ascending: true }),
    supabase
      .from("groups")
      .select("id, name, program_id, programs(name)")
      .eq("club_id", clubId)
      .order("name", { ascending: true }),
  ]);

  if (locationsError || programsError || groupsError) {
    throw new Error("Unable to load schedule filter options.");
  }

  const locationOptions: ScheduleLocationOption[] = (locations ?? []).map(
    (location) => ({
      id: location.id,
      name: location.name,
      active: location.active,
    })
  );

  const programOptions: ScheduleProgramOption[] = (programs ?? []).map(
    (program) => ({
      id: program.id,
      name: program.name,
    })
  );

  const groupOptions: ScheduleGroupOption[] = (groups ?? []).map((group) => {
    const program = asSingle(
      group.programs as { name: string } | { name: string }[] | null
    );

    return {
      id: group.id,
      name: group.name,
      program_id: group.program_id ?? null,
      program_name: program?.name ?? null,
    };
  });

  return {
    clubId,
    options: {
      locations: locationOptions,
      programs: programOptions,
      groups: groupOptions,
    },
  };
}

export async function getClubSchedules(
  query: SchedulesListQuery = {}
): Promise<SchedulesListResult> {
  const { supabase, clubId } = await requireUserClubId();

  const emptyFilters = {
    location: "",
    program: "",
    group: "",
    weekday: null as Weekday | null,
    status: "active" as ScheduleStatusFilter,
  };

  if (!clubId) {
    return {
      clubId: null,
      schedules: [],
      daySections: [],
      filters: emptyFilters,
      filterOptions: { locations: [], programs: [], groups: [] },
      capacityUnavailable: false,
      athletesUnavailable: false,
    };
  }

  const filterOptionsResult = await getScheduleFilterOptions();
  const filterOptions = filterOptionsResult.options;

  let location = query.location?.trim() ?? "";
  let program = query.program?.trim() ?? "";
  let group = query.group?.trim() ?? "";
  const weekday = parseScheduleWeekday(query.weekday);
  const status = parseScheduleStatus(query.status);

  if (location && !filterOptions.locations.some((item) => item.id === location)) {
    location = "";
  }

  if (program && !filterOptions.programs.some((item) => item.id === program)) {
    program = "";
  }

  if (group) {
    const selectedGroup = filterOptions.groups.find((item) => item.id === group);
    if (!selectedGroup) {
      group = "";
    } else if (program && selectedGroup.program_id !== program) {
      group = "";
    }
  }

  let programGroupIds: string[] | null = null;
  if (program) {
    programGroupIds = filterOptions.groups
      .filter((item) => item.program_id === program)
      .map((item) => item.id);

    if (programGroupIds.length === 0) {
      return {
        clubId,
        schedules: [],
        daySections: [],
        filters: { location, program, group, weekday, status },
        filterOptions,
        capacityUnavailable: false,
        athletesUnavailable: false,
      };
    }
  }

  // Full active club schedules for truthful Location/day capacity (rule A).
  // Capacity-path failures must not hide the filtered Schedule list.
  const { data: allActiveRows, error: allActiveError } =
    await fetchAllPages<ScheduleJoinedRow>((from, to) =>
      supabase
        .from("schedule")
        .select(scheduleSelect)
        .eq("club_id", clubId)
        .eq("active", true)
        .range(from, to)
    );

  const capacityLoadFailed = Boolean(allActiveError);
  const activeRows = capacityLoadFailed
    ? []
    : ((allActiveRows ?? []) as ScheduleJoinedRow[]);

  const { data: listRows, error: listError } =
    await fetchAllPages<ScheduleJoinedRow>((from, to) => {
      let listQuery = supabase
        .from("schedule")
        .select(scheduleSelect)
        .eq("club_id", clubId)
        .order("active", { ascending: false })
        .order("weekday", { ascending: true })
        .order("start_time", { ascending: true });

      if (status === "active") {
        listQuery = listQuery.eq("active", true);
      } else if (status === "inactive") {
        listQuery = listQuery.eq("active", false);
      }

      if (location) {
        listQuery = listQuery.eq("location_id", location);
      }

      if (weekday != null) {
        listQuery = listQuery.eq("weekday", weekday);
      }

      if (group) {
        listQuery = listQuery.eq("group_id", group);
      } else if (programGroupIds) {
        listQuery = listQuery.in("group_id", programGroupIds);
      }

      return listQuery.range(from, to);
    });

  if (listError) {
    throw new Error("Unable to load schedules for this club.");
  }

  const visibleRows = (listRows ?? []) as ScheduleJoinedRow[];

  // Membership for all groups needed by visible rows + active capacity buckets.
  const membershipGroupIds = Array.from(
    new Set([
      ...visibleRows.map((row) => row.group_id),
      ...activeRows.map((row) => row.group_id),
    ])
  );

  const { groupMembers, unavailable: membershipUnavailable } =
    await loadActiveGroupMembers(supabase, clubId, membershipGroupIds);

  const capacityUnavailable = capacityLoadFailed || membershipUnavailable;
  const capacityByBucket = new Map<string, LocationDayCapacitySummary>();

  if (!capacityUnavailable) {
    const buckets = new Map<
      string,
      {
        locationId: string;
        locationName: string;
        locationActive: boolean;
        recommendedMax: number | null;
        weekday: Weekday;
        schedules: ScheduleJoinedRow[];
      }
    >();

    for (const row of activeRows) {
      const locationEmbed = asSingle(row.locations);
      const key = `${row.location_id}:${row.weekday}`;
      const existing = buckets.get(key);

      if (existing) {
        existing.schedules.push(row);
        continue;
      }

      buckets.set(key, {
        locationId: row.location_id,
        locationName: locationEmbed?.name ?? "Unknown location",
        locationActive: locationEmbed?.active ?? true,
        recommendedMax: locationEmbed?.recommended_max_athletes ?? null,
        weekday: toWeekday(row.weekday),
        schedules: [row],
      });
    }

    Array.from(buckets.entries()).forEach(([key, bucket]) => {
      capacityByBucket.set(
        key,
        computeBucketCapacity({
          locationId: bucket.locationId,
          locationName: bucket.locationName,
          locationActive: bucket.locationActive,
          recommendedMax: bucket.recommendedMax,
          weekday: bucket.weekday,
          activeSchedules: bucket.schedules,
          groupMembers,
        })
      );
    });
  }

  const schedules = sortSchedules(
    visibleRows.map((row) => {
      const base = mapBaseFields(row);
      const memberSet = groupMembers.get(row.group_id);

      return {
        ...base,
        active_athlete_count: membershipUnavailable
          ? null
          : memberSet
            ? memberSet.size
            : 0,
      };
    })
  );

  const daySections = buildDaySections(
    schedules,
    capacityByBucket,
    capacityUnavailable
  );

  return {
    clubId,
    schedules,
    daySections,
    filters: { location, program, group, weekday, status },
    filterOptions,
    capacityUnavailable,
    athletesUnavailable: membershipUnavailable,
  };
}

export async function getClubScheduleById(
  scheduleId: string
): Promise<{ clubId: string; schedule: ScheduleDetail } | null> {
  const parsedId = scheduleIdSchema.safeParse(scheduleId);

  if (!parsedId.success) {
    return null;
  }

  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return null;
  }

  const { data, error } = await supabase
    .from("schedule")
    .select(scheduleSelect)
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error("Unable to load this schedule.");
  }

  if (!data) {
    return null;
  }

  const row = data as ScheduleJoinedRow;
  const base = mapBaseFields(row);

  // Capacity follow-up must not block Details/Edit when the schedule row loaded.
  const { data: activeAtLocationDay, error: activeError } =
    await fetchAllPages<ScheduleJoinedRow>((from, to) =>
      supabase
        .from("schedule")
        .select(scheduleSelect)
        .eq("club_id", clubId)
        .eq("location_id", row.location_id)
        .eq("weekday", row.weekday)
        .eq("active", true)
        .range(from, to)
    );

  const capacityLoadFailed = Boolean(activeError);
  const activeRows = capacityLoadFailed
    ? []
    : ((activeAtLocationDay ?? []) as ScheduleJoinedRow[]);
  const groupIds = Array.from(
    new Set([row.group_id, ...activeRows.map((item) => item.group_id)])
  );

  const { groupMembers, unavailable: membershipUnavailable } =
    await loadActiveGroupMembers(supabase, clubId, groupIds);

  const capacityUnavailable = capacityLoadFailed || membershipUnavailable;
  let capacity: CapacityComputationResult | null = null;

  if (!capacityUnavailable) {
    const locationEmbed = asSingle(row.locations);
    capacity = computeLocationDayCapacity({
      recommendedMax: locationEmbed?.recommended_max_athletes ?? null,
      intervals: activeRows.map((item) => ({
        scheduleId: item.id,
        groupId: item.group_id,
        startTime: formatScheduleTime(item.start_time),
        endTime: formatScheduleTime(item.end_time),
      })),
      groupMembers,
    });
  }

  const memberSet = groupMembers.get(row.group_id);

  return {
    clubId,
    schedule: {
      ...base,
      club_id: row.club_id,
      coach_id: row.coach_id ?? null,
      created_at: row.created_at ?? null,
      active_athlete_count: membershipUnavailable
        ? null
        : memberSet
          ? memberSet.size
          : 0,
      capacity,
      capacityUnavailable,
    },
  };
}

export async function getScheduleFormOptions(options?: {
  includeLocationId?: string | null;
}): Promise<{
  clubId: string | null;
  groups: ScheduleGroupOption[];
  locations: ScheduleLocationOption[];
}> {
  const { options: filterOptions, clubId } = await getScheduleFilterOptions();

  if (!clubId) {
    return { clubId: null, groups: [], locations: [] };
  }

  const includeLocationId = options?.includeLocationId ?? null;

  return {
    clubId,
    groups: filterOptions.groups,
    locations: filterOptions.locations.filter(
      (location) =>
        location.active ||
        (includeLocationId != null && location.id === includeLocationId)
    ),
  };
}

export function schedulesFiltersNeedRedirect(
  requested: SchedulesListQuery,
  resolved: SchedulesListResult["filters"]
) {
  const requestedLocation = requested.location?.trim() ?? "";
  const requestedProgram = requested.program?.trim() ?? "";
  const requestedGroup = requested.group?.trim() ?? "";
  const requestedWeekday = requested.weekday?.trim() ?? "";
  const requestedStatus = requested.status?.trim() ?? "";

  const resolvedWeekday =
    resolved.weekday == null ? "" : String(resolved.weekday);

  if (
    requestedLocation !== resolved.location ||
    requestedProgram !== resolved.program ||
    requestedGroup !== resolved.group ||
    requestedWeekday !== resolvedWeekday
  ) {
    return true;
  }

  // Invalid weekday strings should be stripped.
  if (requestedWeekday && parseScheduleWeekday(requestedWeekday) == null) {
    return true;
  }

  // Invalid status values canonicalise to default active.
  if (
    requestedStatus &&
    requestedStatus !== "active" &&
    requestedStatus !== "all" &&
    requestedStatus !== "inactive"
  ) {
    return true;
  }

  return false;
}
