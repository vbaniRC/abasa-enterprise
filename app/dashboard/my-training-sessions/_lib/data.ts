import "server-only";

import { z } from "zod";

import { requireClubCoach } from "@/app/dashboard/_lib/coach-gate";
import { createMemberPhotoSignedUrls } from "@/app/dashboard/members/_lib/photos";
import {
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";
import { isoWeekdayFromDateString } from "@/app/dashboard/training-sessions/_lib/date";
import { computeAttendanceCounts } from "@/app/dashboard/training-sessions/_lib/attendance";
import {
  mapSubstitutionState,
  type SessionSubstitutionState,
} from "@/app/dashboard/training-sessions/_lib/substitutions";
import type {
  TrainingSessionAttendanceState,
  TrainingSessionDetail,
  TrainingSessionListItem,
  TrainingSessionStatus,
} from "@/app/dashboard/training-sessions/_lib/types";

const sessionIdSchema = z.string().uuid();

const PAGE_SIZE = 50;

type SessionJoinedRow = {
  id: string;
  club_id: string;
  session_date: string;
  start_time: string;
  end_time: string;
  status: TrainingSessionStatus;
  notes: string | null;
  schedule_id: string | null;
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
  roster_prepared_at: string | null;
  groups:
    | {
        id: string;
        name: string;
        program_id: string | null;
        programs: { id: string; name: string } | { id: string; name: string }[] | null;
      }
    | {
        id: string;
        name: string;
        program_id: string | null;
        programs: { id: string; name: string } | { id: string; name: string }[] | null;
      }[]
    | null;
  locations:
    | { id: string; name: string; active: boolean }
    | { id: string; name: string; active: boolean }[]
    | null;
};

function asSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function mapSessionRow(row: SessionJoinedRow): TrainingSessionListItem {
  const group = asSingle(row.groups);
  const program = asSingle(group?.programs ?? null);
  const location = asSingle(row.locations);

  return {
    id: row.id,
    session_date: row.session_date,
    weekday: isoWeekdayFromDateString(row.session_date) ?? 1,
    start_time: row.start_time,
    end_time: row.end_time,
    status: row.status,
    notes: row.notes,
    group_id: group?.id ?? "",
    group_name: group?.name ?? "—",
    program_id: program?.id ?? group?.program_id ?? null,
    program_name: program?.name ?? null,
    location_id: location?.id ?? "",
    location_name: location?.name ?? "—",
    location_active: location?.active ?? true,
    schedule_id: row.schedule_id,
  };
}

const sessionSelect = `
  id,
  club_id,
  session_date,
  start_time,
  end_time,
  status,
  notes,
  schedule_id,
  created_at,
  updated_at,
  cancelled_at,
  roster_prepared_at,
  groups (
    id,
    name,
    program_id,
    programs ( id, name )
  ),
  locations ( id, name, active )
`;

export async function getMyAssignedTrainingSessions(options?: {
  page?: number;
}): Promise<{
  clubId: string;
  sessions: TrainingSessionListItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
}> {
  const coach = await requireClubCoach();
  const page = Math.max(1, options?.page ?? 1);
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE;
  const supabase = getMembersAuthClient();

  const { data: assignments, error: assignError } = await supabase
    .from("training_session_coaches")
    .select("session_id")
    .eq("profile_id", coach.profile.id)
    .eq("club_id", coach.clubId)
    .is("revoked_at", null);

  if (assignError) {
    throw new Error("Unable to load coach session assignments.");
  }

  const { data: substitutions, error: substitutionError } = await supabase
    .from("coach_training_substitutions")
    .select("training_session_id")
    .eq("substitute_profile_id", coach.profile.id)
    .eq("club_id", coach.clubId)
    .eq("status", "active");

  if (substitutionError && !/coach_training_substitutions/i.test(substitutionError.message)) {
    throw new Error("Unable to load coach substitutions.");
  }

  const sessionIds = Array.from(
    new Set([
      ...((assignments ?? []) as Array<{ session_id: string }>).map(
        (row) => row.session_id
      ),
      ...((substitutions ?? []) as Array<{ training_session_id: string }>).map(
        (row) => row.training_session_id
      ),
    ])
  );
  if (sessionIds.length === 0) {
    return {
      clubId: coach.clubId,
      sessions: [],
      page,
      pageSize: PAGE_SIZE,
      hasMore: false,
    };
  }

  const { data, error } = await supabase
    .from("training_sessions")
    .select(sessionSelect)
    .eq("club_id", coach.clubId)
    .in("id", sessionIds)
    .order("session_date", { ascending: true })
    .order("start_time", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to);

  if (error) {
    throw new Error("Unable to load assigned training sessions.");
  }

  const rows = (data ?? []) as SessionJoinedRow[];
  const hasMore = rows.length > PAGE_SIZE;
  const pageRows = hasMore ? rows.slice(0, PAGE_SIZE) : rows;

  return {
    clubId: coach.clubId,
    sessions: pageRows.map(mapSessionRow),
    page,
    pageSize: PAGE_SIZE,
    hasMore,
  };
}

export async function getMyAssignedTrainingSessionById(
  sessionId: string
): Promise<{ clubId: string; session: TrainingSessionDetail } | null> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return null;
  }

  const coach = await requireClubCoach();
  const supabase = getMembersAuthClient();

  const { data: assignment, error: assignError } = await supabase
    .from("training_session_coaches")
    .select("id")
    .eq("session_id", parsed.data)
    .eq("profile_id", coach.profile.id)
    .eq("club_id", coach.clubId)
    .is("revoked_at", null)
    .maybeSingle();

  if (assignError) {
    throw new Error("Unable to verify coach session assignment.");
  }

  if (!assignment) {
    const { data: substitution, error: substitutionError } = await supabase
      .from("coach_training_substitutions")
      .select("id")
      .eq("training_session_id", parsed.data)
      .eq("substitute_profile_id", coach.profile.id)
      .eq("club_id", coach.clubId)
      .eq("status", "active")
      .maybeSingle();

    if (substitutionError && !/coach_training_substitutions/i.test(substitutionError.message)) {
      throw new Error("Unable to verify coach substitution.");
    }

    if (!substitution) {
      return null;
    }
  }

  const { data, error } = await supabase
    .from("training_sessions")
    .select(sessionSelect)
    .eq("id", parsed.data)
    .eq("club_id", coach.clubId)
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
    clubId: coach.clubId,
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

type RosterRpcMember = {
  member_id: number;
  first_name: string;
  last_name: string;
  photo_path: string | null;
  attendance_status: "present" | "absent" | "justified" | null;
};

export async function getMyAssignedSessionAttendance(
  sessionId: string
): Promise<TrainingSessionAttendanceState | null> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return null;
  }

  await requireClubCoach();
  const supabase = getMembersAuthClient();

  const { data, error } = await supabase.rpc(
    "get_assigned_session_roster_attendance",
    {
      p_session_id: parsed.data,
    } as never
  );

  if (error) {
    throw new Error("Unable to load session roster attendance.");
  }

  const payload = data as {
    ok?: boolean;
    code?: string;
    prepared?: boolean;
    prepared_at?: string | null;
    session_status?: TrainingSessionStatus;
    members?: RosterRpcMember[];
  } | null;

  if (!payload?.ok) {
    if (payload?.code === "forbidden" || payload?.code === "not_found") {
      return null;
    }
    throw new Error("Unable to load session roster attendance.");
  }

  const membersRaw = (payload.members ?? []).map((member) => ({
    id: member.member_id,
    first_name: member.first_name ?? "",
    last_name: member.last_name ?? "",
    photo_path: member.photo_path ?? null,
    status: (member.attendance_status ?? "unmarked") as
      | "present"
      | "absent"
      | "justified"
      | "unmarked",
  }));

  const urlByPath = await createMemberPhotoSignedUrls(
    supabase,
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
    members
      .filter((member) => member.status !== "unmarked")
      .map((member) => ({
        member_id: member.id,
        status: member.status,
      }))
  );

  const closedLookup = (await supabase
    .from("training_sessions")
    .select("attendance_closed_at")
    .eq("id", parsed.data)
    .maybeSingle()) as {
    data: { attendance_closed_at?: string | null } | null;
    error: { message: string } | null;
  };

  return {
    prepared: Boolean(payload.prepared),
    prepared_at: payload.prepared_at ?? null,
    session_status: payload.session_status ?? "scheduled",
    attendance_closed: Boolean(
      !closedLookup.error && closedLookup.data?.attendance_closed_at
    ),
    members,
    counts,
  };
}

export async function getMySessionSubstitutionState(
  sessionId: string
): Promise<SessionSubstitutionState | null> {
  const parsed = sessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    return null;
  }

  await requireClubCoach();
  const supabase = getMembersAuthClient();
  const { data, error } = await supabase.rpc(
    "get_training_session_substitution_state",
    { p_session_id: parsed.data } as never
  );

  if (error) {
    return null;
  }

  return mapSubstitutionState(data);
}
