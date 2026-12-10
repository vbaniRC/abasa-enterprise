import "server-only";

import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import {
  formatScheduleTime,
} from "@/app/dashboard/schedules/_lib/time";
import type {
  ScheduleDetail,
  ScheduleGroupOption,
  ScheduleListItem,
  ScheduleLocationOption,
  Weekday,
} from "@/app/dashboard/schedules/_lib/types";
import { isWeekday } from "@/app/dashboard/schedules/_lib/weekday";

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
    active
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

function mapListItem(row: ScheduleJoinedRow): ScheduleListItem {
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
    program_name: program?.name ?? null,
    location_id: row.location_id,
    location_name: location?.name ?? "Unknown location",
  };
}

function mapDetail(row: ScheduleJoinedRow): ScheduleDetail {
  const group = asSingle(row.groups);
  const location = asSingle(row.locations);
  const program = asSingle(group?.programs ?? null);

  return {
    id: row.id,
    club_id: row.club_id,
    group_id: row.group_id,
    group_name: group?.name ?? "Unknown group",
    program_id: group?.program_id ?? program?.id ?? null,
    program_name: program?.name ?? null,
    location_id: row.location_id,
    location_name: location?.name ?? "Unknown location",
    location_active: location?.active ?? true,
    weekday: toWeekday(row.weekday),
    start_time: formatScheduleTime(row.start_time),
    end_time: formatScheduleTime(row.end_time),
    active: row.active,
    notes: row.notes ?? null,
    coach_id: row.coach_id ?? null,
    created_at: row.created_at ?? null,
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

export function isValidScheduleId(scheduleId: string) {
  return scheduleIdSchema.safeParse(scheduleId).success;
}

export async function getClubSchedules(): Promise<{
  clubId: string | null;
  schedules: ScheduleListItem[];
}> {
  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { clubId: null, schedules: [] };
  }

  const { data, error } = await supabase
    .from("schedule")
    .select(scheduleSelect)
    .eq("club_id", clubId)
    .order("active", { ascending: false })
    .order("weekday", { ascending: true })
    .order("start_time", { ascending: true });

  if (error) {
    throw new Error("Unable to load schedules for this club.");
  }

  const schedules = sortSchedules(
    ((data ?? []) as ScheduleJoinedRow[]).map(mapListItem)
  );

  return { clubId, schedules };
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

  return {
    clubId,
    schedule: mapDetail(data as ScheduleJoinedRow),
  };
}

export async function getScheduleFormOptions(options?: {
  includeLocationId?: string | null;
}): Promise<{
  clubId: string | null;
  groups: ScheduleGroupOption[];
  locations: ScheduleLocationOption[];
}> {
  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { clubId: null, groups: [], locations: [] };
  }

  const [{ data: groups, error: groupsError }, { data: locations, error: locationsError }] =
    await Promise.all([
      supabase
        .from("groups")
        .select("id, name, programs(name)")
        .eq("club_id", clubId)
        .order("name", { ascending: true }),
      supabase
        .from("locations")
        .select("id, name, active")
        .eq("club_id", clubId)
        .order("active", { ascending: false })
        .order("name", { ascending: true }),
    ]);

  if (groupsError) {
    throw new Error("Unable to load groups for schedule forms.");
  }

  if (locationsError) {
    throw new Error("Unable to load locations for schedule forms.");
  }

  const includeLocationId = options?.includeLocationId ?? null;

  const groupOptions: ScheduleGroupOption[] = (groups ?? []).map((group) => {
    const program = asSingle(
      group.programs as { name: string } | { name: string }[] | null
    );

    return {
      id: group.id,
      name: group.name,
      program_name: program?.name ?? null,
    };
  });

  const locationOptions: ScheduleLocationOption[] = (locations ?? [])
    .filter(
      (location) =>
        location.active ||
        (includeLocationId != null && location.id === includeLocationId)
    )
    .map((location) => ({
      id: location.id,
      name: location.name,
      active: location.active,
    }));

  return {
    clubId,
    groups: groupOptions,
    locations: locationOptions,
  };
}
