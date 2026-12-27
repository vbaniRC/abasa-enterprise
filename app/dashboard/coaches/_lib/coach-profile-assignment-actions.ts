"use server";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { todaysTrainingDateIso } from "@/app/dashboard/_lib/todays-training-date";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import { parseCoachId } from "@/app/dashboard/coaches/_lib/coach-input";
import {
  mapCoachScheduleAssignments,
  mapCoachSessionAssignments,
  type CoachProfileAssignmentItem,
} from "@/app/dashboard/coaches/_lib/coach-profile-assignments";

export type CoachProfileAssignmentsResult =
  | {
      ok: true;
      schedules: CoachProfileAssignmentItem[];
      sessions: CoachProfileAssignmentItem[];
      linkedLogin: boolean;
    }
  | { ok: false; message: string };

type NamedRow = { id: string; name: string; club_id: string };

async function loadClubNames(
  table: "groups" | "locations",
  clubId: string,
  ids: string[]
): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) {
    return new Map();
  }

  const admin = getMembersAdminClient();
  const { data, error } = await admin
    .from(table)
    .select("id, name, club_id")
    .eq("club_id", clubId)
    .in("id", unique);

  if (error) {
    throw new Error(`Could not load ${table}.`);
  }

  return new Map(
    ((data ?? []) as NamedRow[])
      .filter((row) => row.club_id === clubId)
      .map((row) => [row.id, row.name])
  );
}

export async function getCoachProfileAssignments(
  coachIdInput: unknown
): Promise<CoachProfileAssignmentsResult> {
  const access = await requireClubManager();
  const coachId = parseCoachId(coachIdInput);

  if (!access.clubId || !coachId) {
    return { ok: false, message: "Coach not found." };
  }

  const admin = getMembersAdminClient();
  const { data: coach, error: coachError } = await admin
    .from("coaches")
    .select("id, club_id, profile_id")
    .eq("id", coachId)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (coachError || !coach || coach.club_id !== access.clubId) {
    return { ok: false, message: "Coach not found." };
  }

  try {
    const { data: scheduleRows, error: scheduleError } = await admin
      .from("schedule")
      .select(
        "id, club_id, coach_id, group_id, location_id, weekday, start_time, end_time, active"
      )
      .eq("club_id", access.clubId)
      .eq("coach_id", coachId)
      .eq("active", true)
      .order("weekday", { ascending: true })
      .order("start_time", { ascending: true })
      .limit(50);

    if (scheduleError) {
      return { ok: false, message: "Could not load training assignments." };
    }

    const schedules = ((scheduleRows ?? []) as Array<{
      id: string;
      club_id: string;
      coach_id: string | null;
      group_id: string | null;
      location_id: string | null;
      weekday: number;
      start_time: string;
      end_time: string;
      active: boolean;
    }>).filter((row) => row.club_id === access.clubId);

    const profileId =
      typeof coach.profile_id === "string" ? coach.profile_id : null;
    const sessionRows: Array<{
      id: string;
      club_id: string;
      group_id: string | null;
      location_id: string | null;
      session_date: string;
      start_time: string;
      end_time: string;
      status: string;
    }> = [];

    if (profileId) {
      const assignmentRows: Array<{
        session_id: string;
        profile_id: string | null;
        club_id: string;
        revoked_at: string | null;
      }> = [];

      for (let from = 0; ; from += 200) {
        const { data, error: assignmentError } = await admin
          .from("training_session_coaches")
          .select("session_id, profile_id, club_id, revoked_at")
          .eq("club_id", access.clubId)
          .eq("profile_id", profileId)
          .is("revoked_at", null)
          .order("session_id", { ascending: true })
          .range(from, from + 199);

        if (assignmentError) {
          return { ok: false, message: "Could not load training assignments." };
        }

        const page = (data ?? []) as typeof assignmentRows;
        assignmentRows.push(...page);
        if (page.length < 200) {
          break;
        }
      }

      const sessionIds = Array.from(
        new Set(
          assignmentRows
            .filter(
              (row) =>
                row.club_id === access.clubId &&
                row.profile_id === profileId &&
                row.revoked_at == null
            )
            .map((row) => row.session_id)
        )
      );

      if (sessionIds.length > 0) {
        const today = todaysTrainingDateIso();
        for (let index = 0; index < sessionIds.length; index += 100) {
          const chunk = sessionIds.slice(index, index + 100);
          const { data: sessions, error: sessionError } = await admin
            .from("training_sessions")
            .select(
              "id, club_id, group_id, location_id, session_date, start_time, end_time, status"
            )
            .eq("club_id", access.clubId)
            .eq("status", "scheduled")
            .gte("session_date", today)
            .in("id", chunk)
            .order("session_date", { ascending: true })
            .order("start_time", { ascending: true });

          if (sessionError) {
            return { ok: false, message: "Could not load training assignments." };
          }

          sessionRows.push(
            ...((sessions ?? []) as typeof sessionRows).filter(
              (row) => row.club_id === access.clubId
            )
          );
        }
      }
    }

    const groupNames = await loadClubNames("groups", access.clubId, [
      ...schedules.map((row) => row.group_id ?? ""),
      ...sessionRows.map((row) => row.group_id ?? ""),
    ]);
    const locationNames = await loadClubNames("locations", access.clubId, [
      ...schedules.map((row) => row.location_id ?? ""),
      ...sessionRows.map((row) => row.location_id ?? ""),
    ]);

    return {
      ok: true,
      linkedLogin: Boolean(profileId),
      schedules: mapCoachScheduleAssignments(
        schedules.map((row) => ({
          id: row.id,
          clubId: row.club_id,
          coachId: row.coach_id,
          groupName: row.group_id ? groupNames.get(row.group_id) ?? null : null,
          locationName: row.location_id
            ? locationNames.get(row.location_id) ?? null
            : null,
          weekday: row.weekday,
          startTime: row.start_time,
          endTime: row.end_time,
          active: row.active,
        })),
        access.clubId,
        coachId
      ),
      sessions: mapCoachSessionAssignments(
        sessionRows.map((row) => ({
          id: row.id,
          clubId: row.club_id,
          groupName: row.group_id ? groupNames.get(row.group_id) ?? null : null,
          locationName: row.location_id
            ? locationNames.get(row.location_id) ?? null
            : null,
          sessionDate: row.session_date,
          startTime: row.start_time,
          endTime: row.end_time,
          status: row.status,
          revokedAt: null,
        })),
        access.clubId,
        todaysTrainingDateIso()
      ),
    };
  } catch {
    return { ok: false, message: "Could not load training assignments." };
  }
}
