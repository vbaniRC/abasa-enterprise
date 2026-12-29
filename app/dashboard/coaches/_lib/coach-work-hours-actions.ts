"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDashboardAccess, requireClubManager } from "@/app/dashboard/_lib/authz";
import { requireClubCoach } from "@/app/dashboard/_lib/coach-gate";
import { hasCoachCapability, isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import {
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";
import {
  COACH_WORK_DEFAULT_TIMEZONE,
  COACH_WORK_RECENT_LIMIT,
  COACH_WORK_REVIEW_LIMIT,
  canApproveWorkRecord,
  isCoachWorkStatus,
  isCoachWorkType,
  durationMinutesFromLocalRange,
  otherWorkRequiresDescription,
  resolveClubTimeZone,
  sliceTimeHm,
  todayInTimeZone,
  validateDurationMinutes,
  type CoachWorkRecord,
  type CoachWorkSessionOption,
  type CoachWorkStatus,
  type CoachWorkType,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";

const uuidSchema = z.string().uuid();
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const draftSchema = z.object({
  recordId: uuidSchema.nullable().optional(),
  coachId: uuidSchema.nullable().optional(),
  trainingSessionId: uuidSchema.nullable().optional(),
  workDate: dateSchema,
  startLocal: timeSchema,
  endLocal: timeSchema,
  workType: z.enum(["TRAINING", "OTHER"]),
  description: z.string().max(500).nullable().optional(),
});

export type CoachWorkActionResult = {
  ok: boolean;
  message?: string;
  record?: Pick<CoachWorkRecord, "id"> & Partial<CoachWorkRecord>;
};

export type CoachWorkWorkspace = {
  available: boolean;
  message: string | null;
  timeZone: string;
  coachId: string | null;
  coachName: string | null;
  isManager: boolean;
  actorId: string;
  records: Array<CoachWorkRecord & { coachName?: string; sessionLabel?: string }>;
  sessions: CoachWorkSessionOption[];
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
      /coach_work_records|save_coach_work_draft|schema cache|does not exist/i.test(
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
    typeof row.ended_at !== "string" ||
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
    ended_at: row.ended_at,
    duration_minutes: Number(row.duration_minutes) || 0,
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
  revalidatePath("/dashboard/my-work-hours");
  revalidatePath("/dashboard/coaches/work-hours");
  revalidatePath("/dashboard/coaches");
  if (coachId) {
    revalidatePath(`/dashboard/coaches/${coachId}`);
  }
}

async function resolveLinkedCoachId(client: UntypedClient) {
  const { data, error } = await client.rpc("get_own_coach_work_identity");
  const payload = data as
    | {
        ok?: boolean;
        coach_id?: string;
        first_name?: string;
        last_name?: string;
      }
    | null;

  if (error || !payload?.ok || !payload.coach_id) {
    return null;
  }

  return {
    id: String(payload.coach_id),
    name: `${payload.first_name ?? ""} ${payload.last_name ?? ""}`.trim(),
  };
}

function mapSessionOption(row: Record<string, unknown>): CoachWorkSessionOption {
  return {
    id: String(row.id),
    session_date: String(row.session_date),
    start_time: sliceTimeHm(String(row.start_time ?? "")),
    end_time: sliceTimeHm(String(row.end_time ?? "")),
    label: `${row.session_date} ${sliceTimeHm(String(row.start_time ?? ""))}–${sliceTimeHm(String(row.end_time ?? ""))}`,
  };
}

async function loadSessionOptions(input: {
  client: UntypedClient;
  clubId: string;
  coachProfileId: string | null;
  manager: boolean;
  timeZone: string;
  includeSessionIds?: string[];
}): Promise<CoachWorkSessionOption[]> {
  const today = todayInTimeZone(input.timeZone);
  let rows: Array<Record<string, unknown>> = [];

  if (input.manager) {
    const { data } = await input.client
      .from("training_sessions")
      .select("id, session_date, start_time, end_time, status")
      .eq("club_id", input.clubId)
      .eq("status", "scheduled")
      .lte("session_date", today)
      .order("session_date", { ascending: false })
      .limit(40);
    rows = (data ?? []) as Array<Record<string, unknown>>;
  } else if (input.coachProfileId) {
    const { data: assignments } = await input.client
      .from("training_session_coaches")
      .select("session_id")
      .eq("profile_id", input.coachProfileId)
      .eq("club_id", input.clubId)
      .is("revoked_at", null)
      .limit(200);

    const sessionIds = ((assignments ?? []) as Array<{ session_id: string }>).map(
      (row) => row.session_id
    );
    if (sessionIds.length > 0) {
      const { data } = await input.client
        .from("training_sessions")
        .select("id, session_date, start_time, end_time, status")
        .in("id", sessionIds)
        .eq("club_id", input.clubId)
        .eq("status", "scheduled")
        .lte("session_date", today)
        .order("session_date", { ascending: false })
        .limit(40);
      rows = (data ?? []) as Array<Record<string, unknown>>;
    }
  }

  const options = rows.map(mapSessionOption);
  const missingIds = (input.includeSessionIds ?? []).filter(
    (id) => id && !options.some((option) => option.id === id)
  );
  if (missingIds.length === 0) {
    return options;
  }

  const { data: extra } = await input.client
    .from("training_sessions")
    .select("id, session_date, start_time, end_time, status")
    .eq("club_id", input.clubId)
    .in("id", missingIds)
    .limit(20);

  return [
    ...options,
    ...((extra ?? []) as Array<Record<string, unknown>>).map(mapSessionOption),
  ];
}

export async function getCoachProfileWorkHours(
  coachId: string
): Promise<CoachWorkWorkspace> {
  const access = await requireClubManager();
  const client = authClient();
  const parsedCoach = uuidSchema.safeParse(coachId);
  const empty: CoachWorkWorkspace = {
    available: false,
    message: "Work hours are not available until the C4a database migration is applied.",
    timeZone: COACH_WORK_DEFAULT_TIMEZONE,
    coachId: parsedCoach.success ? parsedCoach.data : null,
    coachName: null,
    isManager: true,
    actorId: access.profile.id,
    records: [],
    sessions: [],
  };

  if (!access.clubId || !parsedCoach.success) {
    return { ...empty, message: "Coach was not found." };
  }

  if (!(await probeWorkHoursSchema(client))) {
    return empty;
  }

  const { data: coach } = await client
    .from("coaches")
    .select("id, first_name, last_name, club_id, profile_id")
    .eq("id", parsedCoach.data)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (!coach) {
    return { ...empty, available: true, message: "Coach was not found." };
  }

  const timeZone = await loadClubTimeZone(client);
  const { data, error } = await client
    .from("coach_work_records")
    .select("*")
    .eq("club_id", access.clubId)
    .eq("coach_id", parsedCoach.data)
    .order("work_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(COACH_WORK_RECENT_LIMIT);

  if (error) {
    return { ...empty, message: "Work hours could not be loaded." };
  }

  const records = ((data ?? []) as Array<Record<string, unknown>>)
    .map(mapRecord)
    .filter((row): row is CoachWorkRecord => Boolean(row));

  const sessions = await loadSessionOptions({
    client,
    clubId: access.clubId,
    coachProfileId: coach.profile_id ?? null,
    manager: true,
    timeZone,
    includeSessionIds: records
      .map((row) => row.training_session_id)
      .filter((id): id is string => Boolean(id)),
  });

  return {
    available: true,
    message: null,
    timeZone,
    coachId: parsedCoach.data,
    coachName: `${coach.first_name ?? ""} ${coach.last_name ?? ""}`.trim(),
    isManager: true,
    actorId: access.profile.id,
    records,
    sessions,
  };
}

export async function getOwnCoachWorkHours(): Promise<CoachWorkWorkspace> {
  const access = await requireClubCoach();
  const client = authClient();
  const empty: CoachWorkWorkspace = {
    available: false,
    message: "Work hours are not available until the C4a database migration is applied.",
    timeZone: COACH_WORK_DEFAULT_TIMEZONE,
    coachId: null,
    coachName: null,
    isManager: access.canManageClub,
    actorId: access.profile.id,
    records: [],
    sessions: [],
  };

  if (!(await probeWorkHoursSchema(client))) {
    return empty;
  }

  const linked = await resolveLinkedCoachId(client);
  if (!linked) {
    return {
      ...empty,
      available: true,
      message: "This login is not linked to a coach record.",
    };
  }

  const timeZone = await loadClubTimeZone(client);
  const { data, error } = await client
    .from("coach_work_records")
    .select("*")
    .eq("coach_id", linked.id)
    .order("work_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(COACH_WORK_RECENT_LIMIT);

  if (error) {
    return { ...empty, message: "Work hours could not be loaded." };
  }

  const records = ((data ?? []) as Array<Record<string, unknown>>)
    .map(mapRecord)
    .filter((row): row is CoachWorkRecord => Boolean(row));

  const sessions = await loadSessionOptions({
    client,
    clubId: access.clubId,
    coachProfileId: access.profile.id,
    manager: false,
    timeZone,
    includeSessionIds: records
      .map((row) => row.training_session_id)
      .filter((id): id is string => Boolean(id)),
  });

  return {
    available: true,
    message: null,
    timeZone,
    coachId: linked.id,
    coachName: linked.name,
    isManager: access.canManageClub,
    actorId: access.profile.id,
    records,
    sessions,
  };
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
    sessions: [],
  };

  if (!access.clubId) {
    return { ...empty, message: "Club was not found." };
  }

  if (!(await probeWorkHoursSchema(client))) {
    return empty;
  }

  const timeZone = await loadClubTimeZone(client);
  const { data, error } = await client
    .from("coach_work_records")
    .select("*")
    .eq("club_id", access.clubId)
    .eq("status", "submitted")
    .order("submitted_at", { ascending: true })
    .limit(COACH_WORK_REVIEW_LIMIT);

  if (error) {
    return { ...empty, message: "Submitted work could not be loaded." };
  }

  const records = ((data ?? []) as Array<Record<string, unknown>>)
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
  if (sessionIds.length > 0) {
    const { data: sessions } = await client
      .from("training_sessions")
      .select("id, session_date, start_time, end_time")
      .eq("club_id", access.clubId)
      .in("id", sessionIds);
    for (const session of (sessions ?? []) as Array<Record<string, unknown>>) {
      sessionLabels.set(
        String(session.id),
        `${session.session_date} ${sliceTimeHm(String(session.start_time ?? ""))}–${sliceTimeHm(String(session.end_time ?? ""))}`
      );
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
    })),
    sessions: [],
  };
}

async function requireWorkWriter() {
  const access = await getDashboardAccess();
  if (!access.profile || !access.clubId) {
    return { ok: false as const, message: "Authentication required." };
  }

  const manager = isClubManagerProfile({
    role: access.profile.role,
    is_owner: access.profile.is_owner,
  });
  const coach = hasCoachCapability({
    role: access.profile.role,
    coachAccess: access.coachAccess,
  });

  if (!manager && !coach) {
    return { ok: false as const, message: "Not authorized to record work." };
  }

  return {
    ok: true as const,
    access,
    manager,
    coach,
    clubId: access.clubId,
    actorId: access.profile.id,
  };
}

export async function saveCoachWorkDraftAction(input: {
  recordId?: string | null;
  coachId?: string | null;
  trainingSessionId?: string | null;
  workDate: string;
  startLocal: string;
  endLocal: string;
  workType: CoachWorkType;
  description?: string | null;
  submit?: boolean;
}): Promise<CoachWorkActionResult> {
  const writer = await requireWorkWriter();
  if (!writer.ok) {
    return writer;
  }

  const parsed = draftSchema.safeParse({
    ...input,
    recordId: input.recordId ?? null,
    coachId: input.coachId ?? null,
    trainingSessionId: input.trainingSessionId ?? null,
    description: input.description ?? null,
  });
  if (!parsed.success) {
    return { ok: false, message: "Enter a valid work date, times, and work type." };
  }

  const timeZone = await loadClubTimeZone(authClient());
  const durationError = validateDurationMinutes(
    durationMinutesFromLocalRange({
      workDate: parsed.data.workDate,
      startLocal: parsed.data.startLocal,
      endLocal: parsed.data.endLocal,
      timeZone,
    })
  );
  if (durationError) {
    return { ok: false, message: durationError };
  }

  if (
    otherWorkRequiresDescription(parsed.data.workType, parsed.data.description)
  ) {
    return { ok: false, message: "Other work requires a description." };
  }

  if (parsed.data.workType === "TRAINING" && !parsed.data.trainingSessionId) {
    return { ok: false, message: "Training work requires a Training Session." };
  }

  const client = authClient();
  const { data, error } = await client.rpc("save_coach_work_draft", {
    p_record_id: parsed.data.recordId,
    p_coach_id: writer.manager ? parsed.data.coachId : null,
    p_training_session_id:
      parsed.data.workType === "TRAINING" ? parsed.data.trainingSessionId : null,
    p_work_date: parsed.data.workDate,
    p_start_local: parsed.data.startLocal,
    p_end_local: parsed.data.endLocal,
    p_work_type: parsed.data.workType,
    p_description: parsed.data.description,
  });

  if (error) {
    return {
      ok: false,
      message: schemaMissing(error.message)
        ? "Work hours are not available until the C4a database migration is applied."
        : "Work could not be saved.",
    };
  }

  const payload = data as { ok?: boolean; message?: string; record?: { id?: string; coach_id?: string } } | null;
  if (!payload?.ok || !payload.record?.id) {
    return rpcFailure(data, "Work could not be saved.");
  }

  const savedRecord = {
    id: payload.record.id,
    coach_id: payload.record.coach_id,
  };

  if (input.submit) {
    const submitted = await submitCoachWorkRecordAction(payload.record.id);
    revalidateWorkHours(payload.record.coach_id);
    if (!submitted.ok) {
      return {
        ok: false,
        message: submitted.message ?? "Work could not be submitted.",
        record: savedRecord,
      };
    }
    return { ok: true, record: savedRecord };
  }

  revalidateWorkHours(payload.record.coach_id);
  return { ok: true, record: savedRecord };
}

export async function submitCoachWorkRecordAction(
  recordId: string
): Promise<CoachWorkActionResult> {
  const writer = await requireWorkWriter();
  if (!writer.ok) {
    return writer;
  }
  if (!uuidSchema.safeParse(recordId).success) {
    return { ok: false, message: "Work record was not found." };
  }

  const client = authClient();
  const { data, error } = await client.rpc("submit_coach_work_record", {
    p_record_id: recordId,
  });
  if (error) {
    return { ok: false, message: "Work could not be submitted." };
  }
  const payload = data as { ok?: boolean; record?: { coach_id?: string } } | null;
  if (!payload?.ok) {
    return rpcFailure(data, "Work could not be submitted.");
  }
  revalidateWorkHours(payload.record?.coach_id);
  return { ok: true };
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
    return { ok: false, message: "Approved work could not be corrected." };
  }
  const payload = data as { ok?: boolean; record?: { coach_id?: string } } | null;
  if (!payload?.ok) {
    return rpcFailure(data, "Approved work could not be corrected.");
  }
  revalidateWorkHours(payload.record?.coach_id);
  return { ok: true };
}
