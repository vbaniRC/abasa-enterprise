import "server-only";

import { z } from "zod";

import {
  createMemberPhotoSignedUrls,
} from "@/app/dashboard/members/_lib/photos";
import {
  getDashboardAccess,
  requireClubManager,
} from "@/app/dashboard/_lib/authz";
import {
  getMembersAuthClient,
  getMembersAdminClient,
} from "@/app/dashboard/members/_lib/server";
import {
  mapSubstitutionState,
  type SessionSubstituteCandidate,
  type SessionSubstitutionState,
} from "@/app/dashboard/training-sessions/_lib/substitutions";
import { formatScheduleTime } from "@/app/dashboard/schedules/_lib/time";
import { isWeekday } from "@/app/dashboard/schedules/_lib/weekday";
import {
  computeAttendanceCounts,
  statusForMember,
} from "@/app/dashboard/training-sessions/_lib/attendance";
import { isoWeekdayFromDateString } from "@/app/dashboard/training-sessions/_lib/date";
import type {
  AttendanceSessionListItem,
  ScheduleSessionSource,
  TrainingSessionAttendanceState,
  TrainingSessionDetail,
  TrainingSessionListItem,
  TrainingSessionRosterState,
  TrainingSessionStatus,
} from "@/app/dashboard/training-sessions/_lib/types";

async function requireTrainingSessionsManagerClub() {
  const access = await requireClubManager();
  return {
    supabase: getMembersAdminClient(),
    clubId: access.clubId,
    user: access.user,
  };
}

export type SessionCoachAssignmentRow = {
  id: string;
  profile_id: string | null;
  assigned_at: string;
  revoked_at: string | null;
  full_name: string | null;
  email: string | null;
};

export type SessionCoachCandidate = {
  id: string;
  full_name: string | null;
  email: string | null;
};

export async function getSessionCoachAssignments(
  sessionId: string
): Promise<{
  assignments: SessionCoachAssignmentRow[];
  candidates: SessionCoachCandidate[];
} | null> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return null;
  }

  const { supabase, clubId } = await requireTrainingSessionsManagerClub();
  if (!clubId) {
    return null;
  }

  const assignmentsQuery = supabase
    .from("training_session_coaches")
    .select(
      `
          id,
          profile_id,
          assigned_at,
          revoked_at,
          profiles:profile_id (
            full_name,
            email
          )
        `
    )
    .eq("session_id", parsed.data)
    .eq("club_id", clubId)
    .order("assigned_at", { ascending: false });

  const coachAccessQuery = await supabase
    .from("profiles")
    .select("id, full_name, email")
    .eq("club_id", clubId)
    .eq("coach_access", true)
    .order("full_name", { ascending: true });

  const coachesQuery =
    coachAccessQuery.error && /coach_access/i.test(coachAccessQuery.error.message)
      ? await supabase
          .from("profiles")
          .select("id, full_name, email")
          .eq("club_id", clubId)
          .eq("role", "coach")
          .order("full_name", { ascending: true })
      : coachAccessQuery;

  const [{ data: assignments, error: assignError }] = await Promise.all([
    assignmentsQuery,
  ]);
  const coaches = coachesQuery.data;
  const coachError = coachesQuery.error;

  if (assignError || coachError) {
    throw new Error("Unable to load session coach assignments.");
  }

  const mappedAssignments: SessionCoachAssignmentRow[] = (
    (assignments ?? []) as Array<{
      id: string;
      profile_id: string | null;
      assigned_at: string;
      revoked_at: string | null;
      profiles:
        | { full_name: string | null; email: string | null }
        | { full_name: string | null; email: string | null }[]
        | null;
    }>
  ).map((row) => {
    const profile = Array.isArray(row.profiles)
      ? row.profiles[0] ?? null
      : row.profiles;
    return {
      id: row.id,
      profile_id: row.profile_id,
      assigned_at: row.assigned_at,
      revoked_at: row.revoked_at,
      full_name: profile?.full_name ?? null,
      email: profile?.email ?? null,
    };
  });

  const activeProfileIds = new Set(
    mappedAssignments
      .filter((row) => !row.revoked_at && row.profile_id)
      .map((row) => row.profile_id as string)
  );

  const candidates: SessionCoachCandidate[] = ((coaches ?? []) as SessionCoachCandidate[])
    .filter((coach) => !activeProfileIds.has(coach.id));

  return { assignments: mappedAssignments, candidates };
}

export async function getSessionSubstitutionState(sessionId: string): Promise<{
  state: SessionSubstitutionState | null;
  candidates: SessionSubstituteCandidate[];
}> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return { state: null, candidates: [] };
  }

  const access = await getDashboardAccess();
  if (!access.clubId) {
    return { state: null, candidates: [] };
  }

  const supabase = getMembersAuthClient();
  const { data, error } = await supabase.rpc(
    "get_training_session_substitution_state",
    { p_session_id: parsed.data } as never
  );

  if (error) {
    return { state: null, candidates: [] };
  }

  const state = mapSubstitutionState(data);
  if (!state?.can_manage) {
    return { state, candidates: [] };
  }

  const { data: coaches, error: coachError } = await supabase
    .from("coaches")
    .select("id, first_name, last_name, active, profile_id")
    .eq("club_id", access.clubId)
    .eq("active", true)
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true });

  if (coachError) {
    return { state, candidates: [] };
  }

  const candidates = ((coaches ?? []) as Array<{
    id: string;
    first_name: string | null;
    last_name: string | null;
    profile_id: string | null;
  }>)
    .filter((coach) => Boolean(coach.profile_id))
    .map((coach) => ({
      id: coach.id,
      name: `${coach.first_name ?? ""} ${coach.last_name ?? ""}`.trim() || "Coach",
    }));

  return { state, candidates };
}

const sessionIdSchema = z.string().uuid();
const scheduleIdSchema = z.string().uuid();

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
  const { supabase, clubId } = await requireTrainingSessionsManagerClub();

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

  const { supabase, clubId } = await requireTrainingSessionsManagerClub();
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
  const access = await getDashboardAccess();
  return Boolean(access.canManageClub && access.clubId);
}

export async function getTrainingSessionRoster(
  sessionId: string
): Promise<TrainingSessionRosterState | null> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return null;
  }

  const { supabase, clubId } = await requireTrainingSessionsManagerClub();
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

export async function getTrainingSessionAttendance(
  sessionId: string
): Promise<TrainingSessionAttendanceState | null> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return null;
  }

  const { supabase, clubId } = await requireTrainingSessionsManagerClub();
  if (!clubId) {
    return null;
  }

  const sessionLookup = await supabase
    .from("training_sessions")
    .select("id, status, roster_prepared_at, attendance_closed_at")
    .eq("id", parsed.data)
    .eq("club_id", clubId)
    .maybeSingle();

  const sessionResult = sessionLookup.error
    ? await supabase
        .from("training_sessions")
        .select("id, status, roster_prepared_at")
        .eq("id", parsed.data)
        .eq("club_id", clubId)
        .maybeSingle()
    : sessionLookup;

  if (sessionResult.error) {
    throw new Error("Unable to load this training session attendance.");
  }

  const session = sessionResult.data as {
    id: string;
    status: string;
    roster_prepared_at: string | null;
    attendance_closed_at?: string | null;
  } | null;
  if (!session) {
    return null;
  }

  const sessionStatus =
    session.status === "cancelled" ? "cancelled" : "scheduled";
  const preparedAt = session.roster_prepared_at ?? null;
  const attendanceClosed = Boolean(session.attendance_closed_at);

  if (!preparedAt) {
    return {
      prepared: false,
      prepared_at: null,
      session_status: sessionStatus,
      attendance_closed: attendanceClosed,
      members: [],
      counts: {
        present: 0,
        absent: 0,
        justified: 0,
        unmarked: 0,
        roster_count: 0,
      },
    };
  }

  const { data: rosterRows, error: rosterError } = await supabase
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
    throw new Error("Unable to load this training session attendance.");
  }

  const { data: attendanceRows, error: attendanceError } = await supabase
    .from("training_session_attendance")
    .select("member_id, status")
    .eq("session_id", parsed.data)
    .eq("club_id", clubId);

  if (attendanceError) {
    throw new Error("Unable to load this training session attendance.");
  }

  const attendanceSources = (attendanceRows ?? []).map((row) => ({
    member_id: row.member_id,
    status: row.status,
  }));

  const membersRaw = ((rosterRows ?? []) as RosterJoinedRow[]).map((row) => {
    const member = asSingle(row.members);
    const id = member?.id ?? row.member_id;
    return {
      id,
      first_name: member?.first_name ?? "",
      last_name: member?.last_name ?? "",
      photo_path: member?.photo_path ?? null,
      status: statusForMember(id, attendanceSources),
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

  const counts = computeAttendanceCounts(
    members.map((member) => member.id),
    attendanceSources
  );

  return {
    prepared: true,
    prepared_at: preparedAt,
    session_status: sessionStatus,
    attendance_closed: attendanceClosed,
    members,
    counts,
  };
}

export async function listAttendanceSessions(): Promise<
  AttendanceSessionListItem[]
> {
  const { supabase, clubId } = await requireTrainingSessionsManagerClub();
  if (!clubId) {
    return [];
  }

  const { data, error } = await fetchAllPages<SessionJoinedRow>((from, to) =>
    supabase
      .from("training_sessions")
      .select(sessionSelect)
      .eq("club_id", clubId)
      .not("roster_prepared_at", "is", null)
      .order("session_date", { ascending: false })
      .order("start_time", { ascending: true })
      // Unique tie-breaker so range pages cannot skip/repeat sessions.
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (error) {
    throw new Error("Unable to load attendance sessions.");
  }

  const sessions = data ?? [];
  if (sessions.length === 0) {
    return [];
  }

  const sessionIds = sessions.map((row) => row.id);
  const rosterCountBySession = new Map<string, number>();
  const markedCountBySession = new Map<string, number>();

  for (let i = 0; i < sessionIds.length; i += IN_QUERY_CHUNK) {
    const sessionChunk = sessionIds.slice(i, i + IN_QUERY_CHUNK);

    const { data: rosterRows, error: rosterError } = await fetchAllPages<{
      session_id: string;
    }>((from, to) =>
      supabase
        .from("training_session_members")
        .select("session_id")
        .eq("club_id", clubId)
        .in("session_id", sessionChunk)
        .order("session_id", { ascending: true })
        .order("member_id", { ascending: true })
        .range(from, to)
    );

    if (rosterError) {
      throw new Error("Unable to load attendance sessions.");
    }

    for (const row of rosterRows ?? []) {
      rosterCountBySession.set(
        row.session_id,
        (rosterCountBySession.get(row.session_id) ?? 0) + 1
      );
    }

    const { data: markRows, error: markError } = await fetchAllPages<{
      session_id: string;
    }>((from, to) =>
      supabase
        .from("training_session_attendance")
        .select("session_id")
        .eq("club_id", clubId)
        .in("session_id", sessionChunk)
        .order("session_id", { ascending: true })
        .order("member_id", { ascending: true })
        .range(from, to)
    );

    if (markError) {
      throw new Error("Unable to load attendance sessions.");
    }

    for (const row of markRows ?? []) {
      markedCountBySession.set(
        row.session_id,
        (markedCountBySession.get(row.session_id) ?? 0) + 1
      );
    }
  }

  return sessions.map((row) => {
    const mapped = mapSessionRow(row);
    return {
      ...mapped,
      roster_prepared_at: row.roster_prepared_at ?? null,
      roster_count: rosterCountBySession.get(row.id) ?? 0,
      marked_count: markedCountBySession.get(row.id) ?? 0,
    };
  });
}

export async function getScheduleSessionSource(
  scheduleId: string
): Promise<{ clubId: string; schedule: ScheduleSessionSource } | null> {
  const parsed = scheduleIdSchema.safeParse(scheduleId);
  if (!parsed.success) {
    return null;
  }

  const { supabase, clubId } = await requireTrainingSessionsManagerClub();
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
