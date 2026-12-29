"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import {
  COACH_WORK_DEFAULT_TIMEZONE,
  COACH_WORK_REVIEW_LIMIT,
  canApproveWorkRecord,
  durationMinutesFromLocalRange,
  isCoachWorkStatus,
  isCoachWorkType,
  resolveClubTimeZone,
  sliceTimeHm,
  validateDurationMinutes,
  type CoachWorkRecord,
  type CoachWorkStatus,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";

const uuidSchema = z.string().uuid();

export type CoachWorkActionResult = {
  ok: boolean;
  message?: string;
  record?: Pick<CoachWorkRecord, "id"> & Partial<CoachWorkRecord>;
};

export type CoachWorkAuditEntry = {
  id: string;
  work_record_id: string;
  action: string;
  reason: string | null;
  created_at: string;
  before_values: Record<string, unknown> | null;
  after_values: Record<string, unknown> | null;
};

export type CoachWorkWorkspace = {
  available: boolean;
  message: string | null;
  timeZone: string;
  coachId: string | null;
  coachName: string | null;
  isManager: boolean;
  actorId: string;
  records: Array<
    CoachWorkRecord & {
      coachName?: string;
      sessionLabel?: string;
      attendanceClosed?: boolean;
      audit?: CoachWorkAuditEntry[];
    }
  >;
};

type UntypedClient = {
  from: (table: string) => any;
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

function authClient(): UntypedClient {
  return getMembersAuthClient() as unknown as UntypedClient;
}

function schemaMissing(message: string | undefined) {
  return Boolean(
    message &&
      /coach_work_records|close_training_session_attendance|schema cache|does not exist/i.test(
        message
      )
  );
}

async function probeWorkHoursSchema(client: UntypedClient) {
  const { error } = await client.from("coach_work_records").select("id").limit(1);
  if (!error) {
    return true;
  }
  return !schemaMissing(error.message);
}

async function loadClubTimeZone(client: UntypedClient) {
  const { data, error } = await client.rpc("get_coach_work_club_timezone");
  if (error || typeof data !== "string" || !data.trim()) {
    return COACH_WORK_DEFAULT_TIMEZONE;
  }
  return resolveClubTimeZone(data);
}

function mapRecord(row: Record<string, unknown>): CoachWorkRecord | null {
  if (
    typeof row.id !== "string" ||
    typeof row.club_id !== "string" ||
    typeof row.coach_id !== "string" ||
    typeof row.work_date !== "string" ||
    typeof row.started_at !== "string" ||
    typeof row.work_type !== "string" ||
    typeof row.status !== "string" ||
    !isCoachWorkType(row.work_type) ||
    !isCoachWorkStatus(row.status)
  ) {
    return null;
  }

  return {
    id: row.id,
    club_id: row.club_id,
    coach_id: row.coach_id,
    training_session_id:
      typeof row.training_session_id === "string" ? row.training_session_id : null,
    work_date: row.work_date,
    started_at: row.started_at,
    ended_at: typeof row.ended_at === "string" ? row.ended_at : null,
    duration_minutes:
      row.duration_minutes === null || row.duration_minutes === undefined
        ? null
        : Number(row.duration_minutes),
    measured_started_at:
      typeof row.measured_started_at === "string" ? row.measured_started_at : null,
    measured_ended_at:
      typeof row.measured_ended_at === "string" ? row.measured_ended_at : null,
    work_type: row.work_type,
    description: typeof row.description === "string" ? row.description : null,
    status: row.status,
    submitted_at: typeof row.submitted_at === "string" ? row.submitted_at : null,
    submitted_by: typeof row.submitted_by === "string" ? row.submitted_by : null,
    approved_at: typeof row.approved_at === "string" ? row.approved_at : null,
    approved_by: typeof row.approved_by === "string" ? row.approved_by : null,
    rejected_at: typeof row.rejected_at === "string" ? row.rejected_at : null,
    rejected_by: typeof row.rejected_by === "string" ? row.rejected_by : null,
    rejection_reason:
      typeof row.rejection_reason === "string" ? row.rejection_reason : null,
    created_at: typeof row.created_at === "string" ? row.created_at : "",
    created_by: typeof row.created_by === "string" ? row.created_by : "",
    updated_at: typeof row.updated_at === "string" ? row.updated_at : "",
    updated_by: typeof row.updated_by === "string" ? row.updated_by : "",
  };
}

function rpcFailure(data: unknown, fallback: string): CoachWorkActionResult {
  const payload = data as { ok?: boolean; message?: string } | null;
  return {
    ok: false,
    message: payload?.message || fallback,
  };
}

function revalidateWorkHours(coachId?: string | null) {
  revalidatePath("/dashboard/coaches/work-hours");
  revalidatePath("/dashboard/coaches");
  if (coachId) {
    revalidatePath(`/dashboard/coaches/${coachId}`);
  }
}

export async function getClubSubmittedWorkHours(): Promise<CoachWorkWorkspace> {
  const access = await requireClubManager();
  const client = authClient();
  const empty: CoachWorkWorkspace = {
    available: false,
    message: "Work hours are not available until the C4a database migration is applied.",
    timeZone: COACH_WORK_DEFAULT_TIMEZONE,
    coachId: null,
    coachName: null,
    isManager: true,
    actorId: access.profile.id,
    records: [],
  };

  if (!access.clubId) {
    return { ...empty, message: "Club was not found." };
  }

  if (!(await probeWorkHoursSchema(client))) {
    return empty;
  }

  const timeZone = await loadClubTimeZone(client);
  const submittedQuery = await client
    .from("coach_work_records")
    .select("*")
    .eq("club_id", access.clubId)
    .eq("status", "submitted")
    .order("submitted_at", { ascending: true })
    .limit(COACH_WORK_REVIEW_LIMIT);

  if (submittedQuery.error) {
    return { ...empty, message: "Work records could not be loaded." };
  }

  const otherQuery = await client
    .from("coach_work_records")
    .select("*")
    .eq("club_id", access.clubId)
    .in("status", ["draft", "approved", "rejected"])
    .order("work_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(COACH_WORK_REVIEW_LIMIT);

  if (otherQuery.error) {
    return { ...empty, message: "Work records could not be loaded." };
  }

  const records = ([
    ...((submittedQuery.data ?? []) as Array<Record<string, unknown>>),
    ...((otherQuery.data ?? []) as Array<Record<string, unknown>>),
  ])
    .map(mapRecord)
    .filter((row): row is CoachWorkRecord => Boolean(row));

  const coachIds = Array.from(new Set(records.map((row) => row.coach_id)));
  const sessionIds = Array.from(
    new Set(
      records
        .map((row) => row.training_session_id)
        .filter((id): id is string => Boolean(id))
    )
  );
  const recordIds = records.map((row) => row.id);

  const coachNames = new Map<string, string>();
  if (coachIds.length > 0) {
    const { data: coaches } = await client
      .from("coaches")
      .select("id, first_name, last_name")
      .eq("club_id", access.clubId)
      .in("id", coachIds);
    for (const coach of (coaches ?? []) as Array<Record<string, unknown>>) {
      coachNames.set(
        String(coach.id),
        `${coach.first_name ?? ""} ${coach.last_name ?? ""}`.trim()
      );
    }
  }

  const sessionLabels = new Map<string, string>();
  const sessionClosed = new Map<string, boolean>();
  if (sessionIds.length > 0) {
    const { data: sessions } = await client
      .from("training_sessions")
      .select("id, session_date, start_time, end_time, attendance_closed_at")
      .eq("club_id", access.clubId)
      .in("id", sessionIds);
    for (const session of (sessions ?? []) as Array<Record<string, unknown>>) {
      sessionLabels.set(
        String(session.id),
        `${session.session_date} ${sliceTimeHm(String(session.start_time ?? ""))}–${sliceTimeHm(String(session.end_time ?? ""))}`
      );
      sessionClosed.set(
        String(session.id),
        Boolean(session.attendance_closed_at)
      );
    }
  }

  const auditByRecord = new Map<string, CoachWorkAuditEntry[]>();
  if (recordIds.length > 0) {
    const { data: auditRows } = await client
      .from("coach_work_record_audit")
      .select(
        "id, work_record_id, action, reason, created_at, before_values, after_values"
      )
      .eq("club_id", access.clubId)
      .in("work_record_id", recordIds)
      .order("created_at", { ascending: true });
    for (const row of (auditRows ?? []) as Array<Record<string, unknown>>) {
      const recordId = String(row.work_record_id ?? "");
      const entry: CoachWorkAuditEntry = {
        id: String(row.id ?? ""),
        work_record_id: recordId,
        action: String(row.action ?? ""),
        reason: typeof row.reason === "string" ? row.reason : null,
        created_at: typeof row.created_at === "string" ? row.created_at : "",
        before_values:
          row.before_values && typeof row.before_values === "object"
            ? (row.before_values as Record<string, unknown>)
            : null,
        after_values:
          row.after_values && typeof row.after_values === "object"
            ? (row.after_values as Record<string, unknown>)
            : null,
      };
      const current = auditByRecord.get(recordId) ?? [];
      current.push(entry);
      auditByRecord.set(recordId, current);
    }
  }

  return {
    available: true,
    message: null,
    timeZone,
    coachId: null,
    coachName: null,
    isManager: true,
    actorId: access.profile.id,
    records: records.map((row) => ({
      ...row,
      coachName: coachNames.get(row.coach_id) ?? "Coach",
      sessionLabel: row.training_session_id
        ? sessionLabels.get(row.training_session_id) ?? row.description ?? "Training"
        : row.description ?? "Other work",
      attendanceClosed: row.training_session_id
        ? sessionClosed.get(row.training_session_id) === true
        : false,
      audit: auditByRecord.get(row.id) ?? [],
    })),
  };
}

export async function approveCoachWorkRecordAction(
  recordId: string
): Promise<CoachWorkActionResult> {
  const access = await requireClubManager();
  if (!uuidSchema.safeParse(recordId).success) {
    return { ok: false, message: "Work record was not found." };
  }

  const client = authClient();
  const { data: existing } = await client
    .from("coach_work_records")
    .select("id, status, submitted_by, coach_id, club_id")
    .eq("id", recordId)
    .maybeSingle();

  if (!existing || existing.club_id !== access.clubId) {
    return { ok: false, message: "Work record was not found." };
  }

  if (
    !canApproveWorkRecord({
      status: existing.status as CoachWorkStatus,
      submittedBy: existing.submitted_by,
      actorId: access.profile.id,
      isManager: true,
    })
  ) {
    return {
      ok: false,
      message: "You cannot approve work that you submitted.",
    };
  }

  const { data, error } = await client.rpc("approve_coach_work_record", {
    p_record_id: recordId,
  });
  if (error) {
    return { ok: false, message: "Work could not be approved." };
  }
  const payload = data as { ok?: boolean; record?: { coach_id?: string } } | null;
  if (!payload?.ok) {
    return rpcFailure(data, "Work could not be approved.");
  }
  revalidateWorkHours(payload.record?.coach_id ?? existing.coach_id);
  return { ok: true };
}

export async function rejectCoachWorkRecordAction(
  recordId: string,
  reason: string
): Promise<CoachWorkActionResult> {
  await requireClubManager();
  if (!uuidSchema.safeParse(recordId).success) {
    return { ok: false, message: "Work record was not found." };
  }
  if (reason.trim().length < 3) {
    return { ok: false, message: "A rejection reason is required." };
  }

  const client = authClient();
  const { data, error } = await client.rpc("reject_coach_work_record", {
    p_record_id: recordId,
    p_reason: reason.trim(),
  });
  if (error) {
    return { ok: false, message: "Work could not be rejected." };
  }
  const payload = data as { ok?: boolean; record?: { coach_id?: string } } | null;
  if (!payload?.ok) {
    return rpcFailure(data, "Work could not be rejected.");
  }
  revalidateWorkHours(payload.record?.coach_id);
  return { ok: true };
}

export async function correctApprovedCoachWorkRecordAction(input: {
  recordId: string;
  workDate: string;
  startLocal: string;
  endLocal: string;
  description?: string | null;
  reason: string;
}): Promise<CoachWorkActionResult> {
  await requireClubManager();
  if (!uuidSchema.safeParse(input.recordId).success) {
    return { ok: false, message: "Work record was not found." };
  }
  if (input.reason.trim().length < 3) {
    return { ok: false, message: "A correction reason is required." };
  }
  const timeZone = await loadClubTimeZone(authClient());
  const durationError = validateDurationMinutes(
    durationMinutesFromLocalRange({
      workDate: input.workDate,
      startLocal: input.startLocal,
      endLocal: input.endLocal,
      timeZone,
    })
  );
  if (durationError) {
    return { ok: false, message: durationError };
  }

  const client = authClient();
  const { data, error } = await client.rpc("correct_approved_coach_work_record", {
    p_record_id: input.recordId,
    p_work_date: input.workDate,
    p_start_local: input.startLocal,
    p_end_local: input.endLocal,
    p_description: input.description ?? null,
    p_reason: input.reason.trim(),
  });
  if (error) {
    return { ok: false, message: "Work times could not be corrected." };
  }
  const payload = data as { ok?: boolean; record?: { coach_id?: string } } | null;
  if (!payload?.ok) {
    return rpcFailure(data, "Work times could not be corrected.");
  }
  revalidateWorkHours(payload.record?.coach_id);
  return { ok: true };
}
