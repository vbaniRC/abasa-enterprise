"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  getMembersAuthClient,
  requireUserClubId,
} from "@/app/dashboard/members/_lib/server";
import { formatScheduleTime } from "@/app/dashboard/schedules/_lib/time";
import { isWeekday, weekdayLabel } from "@/app/dashboard/schedules/_lib/weekday";
import {
  isoWeekdayFromDateString,
  parseIsoDateParts,
} from "@/app/dashboard/training-sessions/_lib/date";
import {
  mapSaveAttendanceRpcResult,
  validateAttendancePayload,
} from "@/app/dashboard/training-sessions/_lib/attendance";
import { mapPrepareRosterRpcResult } from "@/app/dashboard/training-sessions/_lib/roster";
import type { TrainingSessionActionResult } from "@/app/dashboard/training-sessions/_lib/types";

const sessionIdSchema = z.string().uuid("Invalid training session.");
const scheduleIdSchema = z.string().uuid("Invalid schedule.");

const notesSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || null);

const sessionDateSchema = z
  .string()
  .trim()
  .min(1, "Session date is required.")
  .refine((value) => parseIsoDateParts(value) !== null, {
    message: "Session date must use YYYY-MM-DD format.",
  });

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function isUniqueViolation(error: { code?: string; message?: string } | null) {
  if (!error) {
    return false;
  }

  return (
    error.code === "23505" ||
    (error.message ?? "").toLowerCase().includes("duplicate key") ||
    (error.message ?? "")
      .toLowerCase()
      .includes("idx_training_sessions_template_date_unique")
  );
}

function revalidateTrainingSessionPaths(options?: {
  sessionId?: string;
  scheduleId?: string;
}) {
  revalidatePath("/dashboard/training-sessions");

  if (options?.sessionId) {
    revalidatePath(`/dashboard/training-sessions/${options.sessionId}`);
  }

  if (options?.scheduleId) {
    revalidatePath(`/dashboard/schedules/${options.scheduleId}`);
    revalidatePath("/dashboard/schedules");
  }
}

async function requireTrainingSessionsManager(): Promise<
  | {
      ok: true;
      supabase: Awaited<ReturnType<typeof requireUserClubId>>["supabase"];
      clubId: string;
    }
  | { ok: false; message: string }
> {
  const { supabase, clubId, user } = await requireUserClubId();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role, is_owner")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("[training-sessions] profile permission lookup failed", {
      clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to verify permissions." };
  }

  const canManage =
    Boolean(profile?.is_owner) ||
    ["owner", "admin", "superadmin"].includes(profile?.role ?? "");

  if (!canManage) {
    return {
      ok: false,
      message: "You do not have permission to manage training sessions.",
    };
  }

  return { ok: true, supabase, clubId };
}

async function requireAttendanceRecorder(): Promise<
  | {
      ok: true;
      supabase: Awaited<ReturnType<typeof requireUserClubId>>["supabase"];
      clubId: string;
      manager: boolean;
    }
  | { ok: false; message: string }
> {
  const { supabase, clubId, user } = await requireUserClubId();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role, is_owner, coach_access")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("[training-sessions] attendance permission lookup failed", {
      clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to verify permissions." };
  }

  const manager =
    Boolean(profile?.is_owner) ||
    ["owner", "admin", "superadmin"].includes(profile?.role ?? "");
  const coach =
    Boolean(profile?.coach_access) || profile?.role === "coach";

  if (!manager && !coach) {
    return {
      ok: false,
      message: "You do not have permission to record attendance.",
    };
  }

  return { ok: true, supabase, clubId, manager };
}

function attendanceClosedMessage() {
  return "Attendance cannot be changed after Close Training.";
}

export async function createTrainingSessionFromScheduleAction(
  _previousState: TrainingSessionActionResult,
  formData: FormData
): Promise<TrainingSessionActionResult> {
  const scheduleParsed = scheduleIdSchema.safeParse(
    getString(formData, "schedule_id")
  );
  if (!scheduleParsed.success) {
    return { ok: false, message: "Invalid schedule." };
  }

  const dateParsed = sessionDateSchema.safeParse(
    getString(formData, "session_date")
  );
  if (!dateParsed.success) {
    return {
      ok: false,
      message: dateParsed.error.issues[0]?.message ?? "Invalid session date.",
    };
  }

  const notesParsed = notesSchema.safeParse(getString(formData, "notes"));
  if (!notesParsed.success) {
    return { ok: false, message: "Invalid notes." };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { supabase, clubId } = auth;
  const scheduleId = scheduleParsed.data;
  const sessionDate = dateParsed.data;

  const { data: schedule, error: scheduleError } = await supabase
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
      active
    `
    )
    .eq("id", scheduleId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (scheduleError) {
    console.error("[training-sessions] schedule lookup failed", {
      clubId,
      code: scheduleError.code,
    });
    return { ok: false, message: "Unable to load this schedule." };
  }

  if (!schedule) {
    return { ok: false, message: "Schedule not found for this club." };
  }

  if (!schedule.active) {
    return {
      ok: false,
      message:
        "New training sessions can only be created from active schedules.",
    };
  }

  if (!isWeekday(schedule.weekday)) {
    return { ok: false, message: "This schedule has an invalid weekday." };
  }

  const selectedWeekday = isoWeekdayFromDateString(sessionDate);
  if (!selectedWeekday) {
    return { ok: false, message: "Session date must use YYYY-MM-DD format." };
  }

  if (selectedWeekday !== schedule.weekday) {
    return {
      ok: false,
      message: `Selected date must fall on ${weekdayLabel(
        schedule.weekday
      )} to match this schedule.`,
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id")
    .eq("id", schedule.group_id)
    .eq("club_id", clubId)
    .maybeSingle();

  if (groupError) {
    console.error("[training-sessions] group validation failed", {
      clubId,
      code: groupError.code,
    });
    return { ok: false, message: "Unable to verify the schedule group." };
  }

  if (!group) {
    return {
      ok: false,
      message: "Schedule group was not found for this club.",
    };
  }

  const { data: location, error: locationError } = await supabase
    .from("locations")
    .select("id, active")
    .eq("id", schedule.location_id)
    .eq("club_id", clubId)
    .maybeSingle();

  if (locationError) {
    console.error("[training-sessions] location validation failed", {
      clubId,
      code: locationError.code,
    });
    return { ok: false, message: "Unable to verify the schedule location." };
  }

  if (!location) {
    return {
      ok: false,
      message: "Schedule location was not found for this club.",
    };
  }

  // Inactive locations remain allowed: Schedule is still active until deactivated.
  void location.active;

  const { data: existing, error: existingError } = await supabase
    .from("training_sessions")
    .select("id")
    .eq("club_id", clubId)
    .eq("schedule_id", scheduleId)
    .eq("session_date", sessionDate)
    .maybeSingle();

  if (existingError) {
    console.error("[training-sessions] duplicate precheck failed", {
      clubId,
      code: existingError.code,
    });
    return {
      ok: false,
      message: "Unable to verify whether this training session already exists.",
    };
  }

  if (existing) {
    return {
      ok: false,
      message: "A training session for this schedule and date already exists.",
    };
  }

  const startTime = formatScheduleTime(schedule.start_time);
  const endTime = formatScheduleTime(schedule.end_time);

  if (!startTime || !endTime) {
    return {
      ok: false,
      message: "This schedule has invalid start or end times.",
    };
  }

  const { data: inserted, error: insertError } = await supabase
    .from("training_sessions")
    .insert({
      club_id: clubId,
      schedule_id: schedule.id,
      group_id: schedule.group_id,
      location_id: schedule.location_id,
      session_date: sessionDate,
      start_time: startTime,
      end_time: endTime,
      status: "scheduled",
      notes: notesParsed.data,
      cancelled_at: null,
    })
    .select("id")
    .single();

  if (insertError) {
    if (isUniqueViolation(insertError)) {
      return {
        ok: false,
        message:
          "A training session for this schedule and date already exists.",
      };
    }

    console.error("[training-sessions] create failed", {
      clubId,
      code: insertError.code,
    });
    return { ok: false, message: "Unable to create the training session." };
  }

  if (!inserted?.id) {
    return { ok: false, message: "Unable to create the training session." };
  }

  revalidateTrainingSessionPaths({
    sessionId: inserted.id,
    scheduleId: schedule.id,
  });
  redirect(`/dashboard/training-sessions/${inserted.id}`);
}

export async function updateTrainingSessionNotesAction(
  sessionId: string,
  _previousState: TrainingSessionActionResult,
  formData: FormData
): Promise<TrainingSessionActionResult> {
  const parsedId = sessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { ok: false, message: "Invalid training session." };
  }

  const notesParsed = notesSchema.safeParse(getString(formData, "notes"));
  if (!notesParsed.success) {
    return { ok: false, message: "Invalid notes." };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { supabase, clubId } = auth;

  const { data: existing, error: existingError } = await supabase
    .from("training_sessions")
    .select("id, schedule_id")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[training-sessions] notes lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the training session." };
  }

  if (!existing) {
    return { ok: false, message: "Training session not found." };
  }

  const { error: updateError } = await supabase
    .from("training_sessions")
    .update({
      notes: notesParsed.data,
      updated_at: new Date().toISOString(),
    })
    .eq("id", parsedId.data)
    .eq("club_id", clubId);

  if (updateError) {
    console.error("[training-sessions] notes update failed", {
      clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to update session notes." };
  }

  revalidateTrainingSessionPaths({
    sessionId: parsedId.data,
    scheduleId: existing.schedule_id ?? undefined,
  });

  return { ok: true, message: "Session notes updated." };
}

export async function cancelTrainingSessionAction(
  sessionId: string
): Promise<TrainingSessionActionResult> {
  const parsedId = sessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { ok: false, message: "Invalid training session." };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { supabase, clubId } = auth;

  const { data: existing, error: existingError } = await supabase
    .from("training_sessions")
    .select("id, status, schedule_id")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[training-sessions] cancel lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the training session." };
  }

  if (!existing) {
    return { ok: false, message: "Training session not found." };
  }

  if (existing.status === "cancelled") {
    return { ok: true, message: "Training session is already cancelled." };
  }

  const now = new Date().toISOString();

  const { error: updateError } = await supabase
    .from("training_sessions")
    .update({
      status: "cancelled",
      cancelled_at: now,
      updated_at: now,
    })
    .eq("id", parsedId.data)
    .eq("club_id", clubId);

  if (updateError) {
    console.error("[training-sessions] cancel failed", {
      clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to cancel the training session." };
  }

  revalidateTrainingSessionPaths({
    sessionId: parsedId.data,
    scheduleId: existing.schedule_id ?? undefined,
  });

  return { ok: true, message: "Training session cancelled." };
}

export async function reactivateTrainingSessionAction(
  sessionId: string
): Promise<TrainingSessionActionResult> {
  const parsedId = sessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { ok: false, message: "Invalid training session." };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { supabase, clubId } = auth;

  const { data: existing, error: existingError } = await supabase
    .from("training_sessions")
    .select("id, status, schedule_id")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[training-sessions] reactivate lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the training session." };
  }

  if (!existing) {
    return { ok: false, message: "Training session not found." };
  }

  if (existing.status === "scheduled") {
    return { ok: true, message: "Training session is already scheduled." };
  }

  const now = new Date().toISOString();

  const { error: updateError } = await supabase
    .from("training_sessions")
    .update({
      status: "scheduled",
      cancelled_at: null,
      updated_at: now,
    })
    .eq("id", parsedId.data)
    .eq("club_id", clubId);

  if (updateError) {
    console.error("[training-sessions] reactivate failed", {
      clubId,
      code: updateError.code,
    });
    return {
      ok: false,
      message: "Unable to reactivate the training session.",
    };
  }

  revalidateTrainingSessionPaths({
    sessionId: parsedId.data,
    scheduleId: existing.schedule_id ?? undefined,
  });

  return { ok: true, message: "Training session reactivated." };
}

export async function prepareTrainingSessionRosterAction(
  sessionId: string
): Promise<TrainingSessionActionResult> {
  const parsedId = sessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { ok: false, message: "Invalid training session." };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { supabase, clubId } = auth;

  const { data: existing, error: existingError } = await supabase
    .from("training_sessions")
    .select("id, schedule_id, status, roster_prepared_at")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[training-sessions] roster prepare lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the training session." };
  }

  if (!existing) {
    return { ok: false, message: "Training session not found." };
  }

  if (existing.status === "cancelled") {
    return {
      ok: false,
      message: "A roster cannot be prepared for a cancelled training session.",
    };
  }

  if (existing.roster_prepared_at) {
    return {
      ok: false,
      message: "This training session roster has already been prepared.",
    };
  }

  // Invoke the atomic SECURITY DEFINER RPC with the user JWT so auth.uid() resolves.
  // Cast: @supabase/ssr 0.3 rpc generics collapse Args to never with current Database typings.
  const userClient = getMembersAuthClient();
  const { data, error } = await userClient.rpc(
    "prepare_training_session_roster",
    {
      p_session_id: parsedId.data,
    } as never
  );

  const mapped = mapPrepareRosterRpcResult({
    data: (data as {
      ok?: boolean;
      code?: string;
      message?: string;
      roster_count?: number;
      prepared_at?: string;
    } | null) ?? null,
    error,
  });

  if (!mapped.ok) {
    if (
      mapped.message === "Unable to prepare the training session roster." &&
      error
    ) {
      console.error("[training-sessions] roster prepare rpc failed", {
        clubId,
        code: error.code,
      });
    }

    return { ok: false, message: mapped.message };
  }

  revalidateTrainingSessionPaths({
    sessionId: parsedId.data,
    scheduleId: existing.schedule_id ?? undefined,
  });

  return { ok: true, message: mapped.message };
}

export async function saveTrainingSessionAttendanceAction(
  sessionId: string,
  marks: unknown
): Promise<TrainingSessionActionResult> {
  const parsedId = sessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { ok: false, message: "Invalid training session." };
  }

  const auth = await requireAttendanceRecorder();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { supabase, clubId, manager } = auth;

  const sessionLookup = await supabase
    .from("training_sessions")
    .select("id, schedule_id, status, roster_prepared_at, attendance_closed_at")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  const sessionResult = sessionLookup.error
    ? await supabase
        .from("training_sessions")
        .select("id, schedule_id, status, roster_prepared_at")
        .eq("id", parsedId.data)
        .eq("club_id", clubId)
        .maybeSingle()
    : sessionLookup;

  if (sessionResult.error) {
    console.error("[training-sessions] attendance save lookup failed", {
      clubId,
      code: sessionResult.error.code,
    });
    return { ok: false, message: "Unable to verify the training session." };
  }

  const existing = sessionResult.data as {
    id: string;
    schedule_id: string | null;
    status: string;
    roster_prepared_at: string | null;
    attendance_closed_at?: string | null;
  } | null;
  if (!existing) {
    return { ok: false, message: "Training session not found." };
  }

  if (existing.status === "cancelled") {
    return {
      ok: false,
      message: "Attendance cannot be changed for a cancelled training session.",
    };
  }

  if (existing.attendance_closed_at) {
    return { ok: false, message: attendanceClosedMessage() };
  }

  if (!existing.roster_prepared_at) {
    return {
      ok: false,
      message:
        "Prepare the training session roster before recording Attendance.",
    };
  }

  const userClient = getMembersAuthClient();
  let rosterMemberIds: number[] = [];

  if (manager) {
    const { data: rosterRows, error: rosterError } = await supabase
      .from("training_session_members")
      .select("member_id")
      .eq("session_id", parsedId.data)
      .eq("club_id", clubId);

    if (rosterError) {
      console.error("[training-sessions] attendance roster lookup failed", {
        clubId,
        code: rosterError.code,
      });
      return { ok: false, message: "Unable to verify the frozen session roster." };
    }

    rosterMemberIds = (rosterRows ?? []).map((row) => row.member_id);
  } else {
    const { data: rosterPayload, error: rosterError } = await userClient.rpc(
      "get_assigned_session_roster_attendance",
      { p_session_id: parsedId.data } as never
    );
    const roster = rosterPayload as {
      ok?: boolean;
      members?: Array<{ member_id: number }>;
    } | null;
    if (rosterError || !roster?.ok) {
      return { ok: false, message: "Unable to verify the frozen session roster." };
    }
    rosterMemberIds = (roster.members ?? []).map((row) => row.member_id);
  }

  const validated = validateAttendancePayload(marks, rosterMemberIds);
  if (validated.ok === false) {
    return { ok: false, message: validated.message };
  }

  const { data, error } = await userClient.rpc(
    "save_training_session_attendance",
    {
      p_session_id: parsedId.data,
      p_marks: validated.marks,
    } as never
  );

  const mapped = mapSaveAttendanceRpcResult({
    data: (data as {
      ok?: boolean;
      code?: string;
      message?: string;
      roster_count?: number;
      present?: number;
      absent?: number;
      justified?: number;
      unmarked?: number;
    } | null) ?? null,
    error,
  });

  if (!mapped.ok) {
    if (mapped.message === "Unable to save attendance." && error) {
      console.error("[training-sessions] attendance save rpc failed", {
        clubId,
        code: error.code,
      });
    }
    return { ok: false, message: mapped.message };
  }

  revalidateTrainingSessionPaths({
    sessionId: parsedId.data,
    scheduleId: existing.schedule_id ?? undefined,
  });
  revalidatePath("/dashboard/attendance");
  revalidatePath("/dashboard/my-training-sessions");
  revalidatePath(`/dashboard/my-training-sessions/${parsedId.data}`);

  return { ok: true, message: mapped.message };
}

function revalidateAttendancePaths(sessionId: string, scheduleId?: string) {
  revalidateTrainingSessionPaths({ sessionId, scheduleId });
  revalidatePath("/dashboard/attendance");
  revalidatePath("/dashboard/my-training-sessions");
  revalidatePath(`/dashboard/my-training-sessions/${sessionId}`);
}

export async function closeTrainingSessionAttendanceAction(
  sessionId: string
): Promise<TrainingSessionActionResult> {
  const parsedId = sessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { ok: false, message: "Invalid training session." };
  }

  const auth = await requireAttendanceRecorder();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const userClient = getMembersAuthClient();
  const { data, error } = await userClient.rpc(
    "close_training_session_attendance",
    { p_session_id: parsedId.data } as never
  );

  if (error) {
    console.error("[training-sessions] close attendance rpc failed", {
      clubId: auth.clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to close training." };
  }

  const payload = data as { ok?: boolean; message?: string } | null;
  if (!payload?.ok) {
    return {
      ok: false,
      message: payload?.message ?? "Unable to close training.",
    };
  }

  revalidateAttendancePaths(parsedId.data);
  return { ok: true, message: payload.message ?? "Training closed." };
}

export async function reopenTrainingSessionAttendanceAction(
  sessionId: string
): Promise<TrainingSessionActionResult> {
  const parsedId = sessionIdSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { ok: false, message: "Invalid training session." };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const userClient = getMembersAuthClient();
  const { data, error } = await userClient.rpc(
    "reopen_training_session_attendance",
    { p_session_id: parsedId.data } as never
  );

  if (error) {
    console.error("[training-sessions] reopen attendance rpc failed", {
      clubId: auth.clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to reopen attendance." };
  }

  const payload = data as { ok?: boolean; message?: string } | null;
  if (!payload?.ok) {
    return {
      ok: false,
      message: payload?.message ?? "Unable to reopen attendance.",
    };
  }

  revalidateAttendancePaths(parsedId.data);
  return { ok: true, message: "Attendance reopened." };
}

const profileIdSchema = z.string().uuid("Invalid coach profile.");
const assignmentIdSchema = z.string().uuid("Invalid assignment.");

function availabilityWarningResult(payload: {
  message?: string;
  code?: string;
  stale?: boolean;
  evaluation?: {
    fingerprint?: string;
    reasons?: Array<{ code?: string; label?: string }>;
  };
}): TrainingSessionActionResult {
  return {
    ok: false,
    code: payload.code,
    stale: payload.stale === true,
    fingerprint: payload.evaluation?.fingerprint,
    reasons: payload.evaluation?.reasons ?? [],
    message: payload.message ?? "Review the availability warning before saving.",
  };
}

export async function assignTrainingSessionCoachAction(
  sessionId: string,
  profileId: string,
  availabilityAck?: string | null
): Promise<TrainingSessionActionResult> {
  const parsedSession = sessionIdSchema.safeParse(sessionId);
  const parsedProfile = profileIdSchema.safeParse(profileId);
  if (!parsedSession.success || !parsedProfile.success) {
    return { ok: false, message: "Invalid session or coach profile." };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const userClient = getMembersAuthClient();
  const { data, error } = await userClient.rpc("assign_training_session_coach", {
    p_session_id: parsedSession.data,
    p_profile_id: parsedProfile.data,
    p_availability_ack: availabilityAck || null,
  } as never);

  if (error) {
    console.error("[training-sessions] assign coach rpc failed", {
      code: error.code,
    });
    return { ok: false, message: "Unable to assign coach." };
  }

  const payload = data as {
    ok?: boolean;
    code?: string;
    message?: string;
    stale?: boolean;
    evaluation?: {
      fingerprint?: string;
      reasons?: Array<{ code?: string; label?: string }>;
    };
  } | null;
  if (!payload?.ok) {
    if (payload?.code === "availability_warning") {
      return availabilityWarningResult(payload);
    }
    return {
      ok: false,
      message: payload?.message ?? "Unable to assign coach.",
    };
  }

  revalidatePath(`/dashboard/training-sessions/${parsedSession.data}`);
  revalidatePath("/dashboard/my-training-sessions");
  return { ok: true, message: "Coach assigned to this session." };
}

export async function revokeTrainingSessionCoachAction(
  sessionId: string,
  assignmentId: string
): Promise<TrainingSessionActionResult> {
  const parsedSession = sessionIdSchema.safeParse(sessionId);
  const parsedAssignment = assignmentIdSchema.safeParse(assignmentId);
  if (!parsedSession.success || !parsedAssignment.success) {
    return { ok: false, message: "Invalid session or assignment." };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const userClient = getMembersAuthClient();
  const { data, error } = await userClient.rpc("revoke_training_session_coach", {
    p_assignment_id: parsedAssignment.data,
  } as never);

  if (error) {
    console.error("[training-sessions] revoke coach rpc failed", {
      code: error.code,
    });
    return { ok: false, message: "Unable to revoke coach assignment." };
  }

  const payload = data as { ok?: boolean; message?: string } | null;
  if (!payload?.ok) {
    return {
      ok: false,
      message: payload?.message ?? "Unable to revoke coach assignment.",
    };
  }

  revalidatePath(`/dashboard/training-sessions/${parsedSession.data}`);
  revalidatePath("/dashboard/my-training-sessions");
  return { ok: true, message: "Coach assignment revoked." };
}

const coachIdSchema = z.string().uuid("Invalid coach.");
const substitutionReasonSchema = z
  .string()
  .trim()
  .min(3, "Enter a reason of at least 3 characters.")
  .max(500, "Reason must be 500 characters or fewer.");

export async function assignTrainingSessionSubstituteAction(
  sessionId: string,
  originalCoachId: string,
  substituteCoachId: string,
  reason: string,
  availabilityAck?: string | null
): Promise<TrainingSessionActionResult> {
  const parsedSession = sessionIdSchema.safeParse(sessionId);
  const parsedOriginal = coachIdSchema.safeParse(originalCoachId);
  const parsedSubstitute = coachIdSchema.safeParse(substituteCoachId);
  const parsedReason = substitutionReasonSchema.safeParse(reason);
  if (
    !parsedSession.success ||
    !parsedOriginal.success ||
    !parsedSubstitute.success ||
    !parsedReason.success
  ) {
    return {
      ok: false,
      message:
        parsedReason.success === false
          ? parsedReason.error.issues[0]?.message ?? "Invalid substitution."
          : "Invalid session or coach.",
    };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const userClient = getMembersAuthClient();
  const { data, error } = await userClient.rpc(
    "assign_training_session_substitute",
    {
      p_session_id: parsedSession.data,
      p_original_coach_id: parsedOriginal.data,
      p_substitute_coach_id: parsedSubstitute.data,
      p_reason: parsedReason.data,
      p_availability_ack: availabilityAck || null,
    } as never
  );

  if (error) {
    console.error("[training-sessions] assign substitute rpc failed", {
      code: error.code,
    });
    return { ok: false, message: "Unable to assign a substitute." };
  }

  const payload = data as {
    ok?: boolean;
    code?: string;
    message?: string;
    stale?: boolean;
    evaluation?: {
      fingerprint?: string;
      reasons?: Array<{ code?: string; label?: string }>;
    };
  } | null;
  if (!payload?.ok) {
    if (payload?.code === "availability_warning") {
      return availabilityWarningResult(payload);
    }
    return {
      ok: false,
      message: payload?.message ?? "Unable to assign a substitute.",
    };
  }

  revalidatePath(`/dashboard/training-sessions/${parsedSession.data}`);
  revalidatePath("/dashboard/my-training-sessions");
  return { ok: true, message: "Substitute assigned." };
}

export async function cancelTrainingSessionSubstituteAction(
  sessionId: string,
  reason: string
): Promise<TrainingSessionActionResult> {
  const parsedSession = sessionIdSchema.safeParse(sessionId);
  const parsedReason = substitutionReasonSchema.safeParse(reason);
  if (!parsedSession.success || !parsedReason.success) {
    return {
      ok: false,
      message:
        parsedReason.success === false
          ? parsedReason.error.issues[0]?.message ?? "Invalid cancellation."
          : "Invalid training session.",
    };
  }

  const auth = await requireTrainingSessionsManager();
  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const userClient = getMembersAuthClient();
  const { data, error } = await userClient.rpc(
    "cancel_training_session_substitute",
    {
      p_session_id: parsedSession.data,
      p_reason: parsedReason.data,
    } as never
  );

  if (error) {
    console.error("[training-sessions] cancel substitute rpc failed", {
      code: error.code,
    });
    return { ok: false, message: "Unable to cancel the substitute." };
  }

  const payload = data as { ok?: boolean; message?: string } | null;
  if (!payload?.ok) {
    return {
      ok: false,
      message: payload?.message ?? "Unable to cancel the substitute.",
    };
  }

  revalidatePath(`/dashboard/training-sessions/${parsedSession.data}`);
  revalidatePath("/dashboard/my-training-sessions");
  return { ok: true, message: "Substitute cancelled." };
}
