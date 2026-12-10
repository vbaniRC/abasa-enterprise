import "server-only";

import { z } from "zod";

import {
  createMemberPhotoSignedUrls,
} from "@/app/dashboard/members/_lib/photos";
import {
  getMembersAuthClient,
  requireUserClubId,
} from "@/app/dashboard/members/_lib/server";
import { formatScheduleTime } from "@/app/dashboard/schedules/_lib/time";
import { isWeekday } from "@/app/dashboard/schedules/_lib/weekday";
import { isoWeekdayFromDateString } from "@/app/dashboard/training-sessions/_lib/date";
import type {
  ScheduleSessionSource,
  TrainingSessionDetail,
  TrainingSessionListItem,
  TrainingSessionRosterState,
  TrainingSessionStatus,
} from "@/app/dashboard/training-sessions/_lib/types";

const sessionIdSchema = z.string().uuid();
const scheduleIdSchema = z.string().uuid();

type GroupEmbed = {
  id: string;
  name: string;
  program_id: string | null;
  programs:
    | { id: string; name: string }
    | { id: string; name: string }[]
    | null;
};

type LocationEmbed = {
  id: string;
  name: string;
  active: boolean;
};

type SessionJoinedRow = {
  id: string;
  club_id: string;
  schedule_id: string | null;
  group_id: string;
  location_id: string;
  session_date: string;
  start_time: string;
  end_time: string;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
  roster_prepared_at: string | null;
  groups: GroupEmbed | GroupEmbed[] | null;
  locations: LocationEmbed | LocationEmbed[] | null;
};

type RosterJoinedRow = {
  member_id: number;
  members:
    | {
        id: number;
        first_name: string;
        last_name: string;
        photo_path: string | null;
      }
    | {
        id: number;
        first_name: string;
        last_name: string;
        photo_path: string | null;
      }[]
    | null;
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
  groups: GroupEmbed | GroupEmbed[] | null;
  locations: LocationEmbed | LocationEmbed[] | null;
};

const sessionSelect = `
  id,
  club_id,
  schedule_id,
  group_id,
  location_id,
  session_date,
  start_time,
  end_time,
  status,
  notes,
  created_at,
  updated_at,
  cancelled_at,
  roster_prepared_at,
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

function toStatus(value: string): TrainingSessionStatus {
  return value === "cancelled" ? "cancelled" : "scheduled";
}

function mapSessionRow(row: SessionJoinedRow): TrainingSessionListItem {
  const group = asSingle(row.groups);
  const location = asSingle(row.locations);
  const program = asSingle(group?.programs ?? null);
  const weekday = isoWeekdayFromDateString(row.session_date) ?? 1;

  return {
    id: row.id,
    session_date: row.session_date,
    weekday,
    start_time: formatScheduleTime(row.start_time),
    end_time: formatScheduleTime(row.end_time),
    status: toStatus(row.status),
    notes: row.notes ?? null,
    group_id: row.group_id,
    group_name: group?.name ?? "Unknown group",
    program_id: group?.program_id ?? program?.id ?? null,
    program_name: program?.name ?? null,
    location_id: row.location_id,
    location_name: location?.name ?? "Unknown location",
    location_active: location?.active ?? true,
    schedule_id: row.schedule_id,
  };
}

export function isValidTrainingSessionId(sessionId: string) {
  return sessionIdSchema.safeParse(sessionId).success;
}

export function isValidScheduleId(scheduleId: string) {
  return scheduleIdSchema.safeParse(scheduleId).success;
}

export async function getClubTrainingSessions(): Promise<{
  clubId: string | null;
  sessions: TrainingSessionListItem[];
}> {
  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { clubId: null, sessions: [] };
  }

  const { data, error } = await supabase
    .from("training_sessions")
    .select(sessionSelect)
    .eq("club_id", clubId)
    .order("session_date", { ascending: true })
    .order("start_time", { ascending: true });

  if (error) {
    throw new Error("Unable to load training sessions for this club.");
  }

  return {
    clubId,
    sessions: ((data ?? []) as SessionJoinedRow[]).map(mapSessionRow),
  };
}

export async function getClubTrainingSessionById(
  sessionId: string
): Promise<{ clubId: string; session: TrainingSessionDetail } | null> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return null;
  }

  const { supabase, clubId } = await requireUserClubId();
  if (!clubId) {
    return null;
  }

  const { data, error } = await supabase
    .from("training_sessions")
    .select(sessionSelect)
    .eq("id", parsed.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error("Unable to load this training session.");
  }

  if (!data) {
    return null;
  }

  const row = data as SessionJoinedRow;
  const base = mapSessionRow(row);

  return {
    clubId,
    session: {
      ...base,
      club_id: row.club_id,
      created_at: row.created_at,
      updated_at: row.updated_at,
      cancelled_at: row.cancelled_at,
      roster_prepared_at: row.roster_prepared_at ?? null,
    },
  };
}

export async function canManageTrainingSessions(): Promise<boolean> {
  const { supabase, clubId, user } = await requireUserClubId();

  if (!clubId) {
    return false;
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role, is_owner")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !profile) {
    return false;
  }

  return (
    Boolean(profile.is_owner) ||
    ["owner", "admin", "superadmin"].includes(profile.role ?? "")
  );
}

export async function getTrainingSessionRoster(
  sessionId: string
): Promise<TrainingSessionRosterState | null> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return null;
  }

  const { supabase, clubId } = await requireUserClubId();
  if (!clubId) {
    return null;
  }

  const { data: session, error: sessionError } = await supabase
    .from("training_sessions")
    .select("id, roster_prepared_at")
    .eq("id", parsed.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (sessionError) {
    throw new Error("Unable to load this training session roster.");
  }

  if (!session) {
    return null;
  }

  const preparedAt = session.roster_prepared_at ?? null;

  if (!preparedAt) {
    return {
      prepared: false,
      prepared_at: null,
      count: 0,
      members: [],
    };
  }

  const { data: rows, error: rosterError } = await supabase
    .from("training_session_members")
    .select(
      `
      member_id,
      members (
        id,
        first_name,
        last_name,
        photo_path
      )
    `
    )
    .eq("session_id", parsed.data)
    .eq("club_id", clubId)
    .order("member_id", { ascending: true });

  if (rosterError) {
    throw new Error("Unable to load this training session roster.");
  }

  const membersRaw = ((rows ?? []) as RosterJoinedRow[]).map((row) => {
    const member = asSingle(row.members);
    return {
      id: member?.id ?? row.member_id,
      first_name: member?.first_name ?? "",
      last_name: member?.last_name ?? "",
      photo_path: member?.photo_path ?? null,
    };
  });

  const storage = getMembersAuthClient();
  const urlByPath = await createMemberPhotoSignedUrls(
    storage,
    membersRaw.map((member) => member.photo_path)
  );

  const members = membersRaw.map((member) => ({
    ...member,
    photoUrl: member.photo_path
      ? urlByPath.get(member.photo_path) ?? null
      : null,
  }));

  return {
    prepared: true,
    prepared_at: preparedAt,
    count: members.length,
    members,
  };
}

export async function getScheduleSessionSource(
  scheduleId: string
): Promise<{ clubId: string; schedule: ScheduleSessionSource } | null> {
  const parsed = scheduleIdSchema.safeParse(scheduleId);
  if (!parsed.success) {
    return null;
  }

  const { supabase, clubId } = await requireUserClubId();
  if (!clubId) {
    return null;
  }

  const { data, error } = await supabase
    .from("schedule")
    .select(
      `
      id,
      club_id,
      group_id,
      location_id,
      weekday,
      start_time,
      end_time,
      active,
      notes,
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
    `
    )
    .eq("id", parsed.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error("Unable to load this schedule.");
  }

  if (!data) {
    return null;
  }

  const row = data as ScheduleJoinedRow;
  if (!isWeekday(row.weekday)) {
    throw new Error("Invalid weekday on schedule row.");
  }

  const group = asSingle(row.groups);
  const location = asSingle(row.locations);
  const program = asSingle(group?.programs ?? null);

  return {
    clubId,
    schedule: {
      id: row.id,
      active: row.active,
      weekday: row.weekday,
      start_time: formatScheduleTime(row.start_time),
      end_time: formatScheduleTime(row.end_time),
      notes: row.notes ?? null,
      group_id: row.group_id,
      group_name: group?.name ?? "Unknown group",
      program_id: group?.program_id ?? program?.id ?? null,
      program_name: program?.name ?? null,
      location_id: row.location_id,
      location_name: location?.name ?? "Unknown location",
      location_active: location?.active ?? true,
    },
  };
}
