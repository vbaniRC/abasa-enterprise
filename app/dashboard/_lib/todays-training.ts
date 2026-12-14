import "server-only";

import { z } from "zod";

import { todaysTrainingDateIso } from "@/app/dashboard/_lib/todays-training-date";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import { formatScheduleTime } from "@/app/dashboard/schedules/_lib/time";

export { todaysTrainingDateIso } from "@/app/dashboard/_lib/todays-training-date";

const clubIdSchema = z.string().uuid();

export type TodaysTrainingStatus = "scheduled" | string;

export type TodaysTrainingCoach = {
  profileId: string | null;
  fullName: string | null;
};

export type TodaysTrainingSession = {
  id: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  status: TodaysTrainingStatus;
  groupId: string;
  groupName: string;
  locationId: string;
  locationName: string;
  coaches: TodaysTrainingCoach[];
};

type GroupEmbed = {
  id: string;
  name: string;
};

type LocationEmbed = {
  id: string;
  name: string;
};

type SessionJoinedRow = {
  id: string;
  session_date: string;
  start_time: string;
  end_time: string;
  status: string;
  group_id: string;
  location_id: string;
  groups: GroupEmbed | GroupEmbed[] | null;
  locations: LocationEmbed | LocationEmbed[] | null;
};

type CoachJoinedRow = {
  session_id: string;
  profile_id: string | null;
  profiles:
    | { full_name: string | null }
    | { full_name: string | null }[]
    | null;
};

function asSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null;
  }

  return Array.isArray(value) ? value[0] ?? null : value;
}

const sessionSelect = `
  id,
  session_date,
  start_time,
  end_time,
  status,
  group_id,
  location_id,
  groups (
    id,
    name
  ),
  locations (
    id,
    name
  )
`;

/**
 * Load non-cancelled training sessions for a club on the club-local today.
 * Call after `requireClubManager()` (or equivalent) with that manager's club_id.
 * Server-only: uses the dashboard admin client; never import from client components.
 */
export async function getTodaysTraining(
  clubId: string,
  options?: { now?: Date }
): Promise<TodaysTrainingSession[]> {
  const parsedClubId = clubIdSchema.parse(clubId);
  const supabase = getMembersAdminClient();
  const todayIso = todaysTrainingDateIso(options?.now);

  const { data, error } = await supabase
    .from("training_sessions")
    .select(sessionSelect)
    .eq("club_id", parsedClubId)
    .eq("session_date", todayIso)
    .neq("status", "cancelled")
    .order("start_time", { ascending: true });

  if (error) {
    throw new Error("Unable to load today's training sessions.");
  }

  const rows = (data ?? []) as SessionJoinedRow[];
  if (rows.length === 0) {
    return [];
  }

  const sessionIds = rows.map((row) => row.id);
  const { data: coachRows, error: coachError } = await supabase
    .from("training_session_coaches")
    .select(
      `
      session_id,
      profile_id,
      profiles:profile_id (
        full_name
      )
    `
    )
    .eq("club_id", parsedClubId)
    .in("session_id", sessionIds)
    .is("revoked_at", null);

  if (coachError) {
    throw new Error("Unable to load today's training coaches.");
  }

  const coachesBySession = new Map<string, TodaysTrainingCoach[]>();
  for (const row of (coachRows ?? []) as CoachJoinedRow[]) {
    const profile = asSingle(row.profiles);
    const list = coachesBySession.get(row.session_id) ?? [];
    list.push({
      profileId: row.profile_id,
      fullName: profile?.full_name ?? null,
    });
    coachesBySession.set(row.session_id, list);
  }

  return rows.map((row) => {
    const group = asSingle(row.groups);
    const location = asSingle(row.locations);

    return {
      id: row.id,
      sessionDate: row.session_date,
      startTime: formatScheduleTime(row.start_time),
      endTime: formatScheduleTime(row.end_time),
      status: row.status,
      groupId: row.group_id,
      groupName: group?.name ?? "Unknown group",
      locationId: row.location_id,
      locationName: location?.name ?? "Unknown location",
      coaches: coachesBySession.get(row.id) ?? [],
    };
  });
}
