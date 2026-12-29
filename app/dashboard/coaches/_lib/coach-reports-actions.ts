"use server";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { loadClubCoachTerminology } from "@/app/dashboard/coaches/_lib/coach-terminology-server";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import {
  COACH_WORK_DEFAULT_TIMEZONE,
  isCoachWorkStatus,
  resolveClubTimeZone,
  sliceTimeHm,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import {
  currentMonthInTimeZone,
  monthDateBounds,
  type MonthlyWorkSourceRecord,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";
import {
  calculateCoachCompensationPreview,
  calculateMonthlyCompensationPreview,
  type CompensationPreviewAgreement,
  type CompensationPreviewCoach,
  type CompensationPreviewSession,
  type CompensationPreviewWorkRecord,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";
import type { CompensationRecordStatus } from "@/app/dashboard/coaches/_lib/coach-compensation-approval";
import {
  COACH_REPORT_EXPORT_ROW_LIMIT,
  buildApprovedCompensationReport,
  buildCompensationHistoryReport,
  buildCompensationPreviewReport,
  buildWorkHoursReport,
  exactMinorText,
  parseCoachReportFilters,
  type ApprovedCompensationSource,
  type CoachReportDocument,
  type CoachReportFilters,
  type CompensationAuditSource,
} from "@/app/dashboard/coaches/_lib/coach-reports";

const QUERY_CHUNK = 100;
const PAGE_SIZE = 500;
const MAX_PAGES = 40;

type UntypedClient = {
  from: (table: string) => any;
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

export type CoachReportCoachOption = { id: string; name: string };

export type CoachReportsWorkspace = {
  available: boolean;
  message: string | null;
  timeZone: string;
  year: number;
  month: number;
  coaches: CoachReportCoachOption[];
};

function authClient(): UntypedClient {
  return getMembersAuthClient() as unknown as UntypedClient;
}

function coachName(row: Record<string, unknown>) {
  return `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim() || "Coach";
}

function chunk<T>(items: T[], size: number) {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
}

async function loadPagedRows(
  run: (
    from: number,
    to: number
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<
  | { ok: true; rows: Array<Record<string, unknown>> }
  | { ok: false; message: string }
> {
  const rows: Array<Record<string, unknown>> = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const { data, error } = await run(from, from + PAGE_SIZE - 1);
    if (error) return { ok: false, message: error.message };
    const batch = (data ?? []) as Array<Record<string, unknown>>;
    rows.push(...batch);
    if (rows.length > COACH_REPORT_EXPORT_ROW_LIMIT) {
      return {
        ok: false,
        message: "This export exceeds the safe row limit. Narrow the filters and try again.",
      };
    }
    if (batch.length < PAGE_SIZE) return { ok: true, rows };
  }
  const peek = await run(
    COACH_REPORT_EXPORT_ROW_LIMIT,
    COACH_REPORT_EXPORT_ROW_LIMIT
  );
  if (peek.error) return { ok: false, message: peek.error.message };
  const extra = (peek.data ?? []) as Array<Record<string, unknown>>;
  if (extra.length > 0 || rows.length > COACH_REPORT_EXPORT_ROW_LIMIT) {
    return {
      ok: false,
      message: "This export exceeds the safe row limit. Narrow the filters and try again.",
    };
  }
  return { ok: true, rows };
}

async function loadClubTimeZone(client: UntypedClient) {
  const { data, error } = await client.rpc("get_coach_work_club_timezone");
  if (error || typeof data !== "string" || !data.trim()) {
    return COACH_WORK_DEFAULT_TIMEZONE;
  }
  return resolveClubTimeZone(data);
}

async function loadClubName(client: UntypedClient, clubId: string) {
  const { data } = await client.from("club").select("name").eq("id", clubId).maybeSingle();
  const name = typeof data?.name === "string" ? data.name.trim() : "";
  return name || "Club";
}

async function loadCoaches(
  client: UntypedClient,
  clubId: string
): Promise<
  | { ok: true; coaches: CompensationPreviewCoach[] }
  | { ok: false; message: string }
> {
  const query = await loadPagedRows((from, to) =>
    client
      .from("coaches")
      .select("id, club_id, first_name, last_name")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  if (query.ok === false) return { ok: false, message: query.message };
  const coaches = query.rows
    .filter((row) => String(row.club_id ?? "") === clubId && typeof row.id === "string")
    .map((row) => ({
      id: String(row.id),
      clubId,
      name: coachName(row),
    }));
  return { ok: true as const, coaches };
}

async function loadProfileNames(
  client: UntypedClient,
  clubId: string,
  ids: string[]
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  for (const idChunk of chunk(unique, QUERY_CHUNK)) {
    const { data } = await client
      .from("profiles")
      .select("id, full_name, club_id")
      .eq("club_id", clubId)
      .in("id", idChunk);
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      if (typeof row.id === "string") {
        names.set(row.id, String(row.full_name ?? "").trim() || "Manager");
      }
    }
  }
  return names;
}

export async function getCoachReportsWorkspace(): Promise<CoachReportsWorkspace> {
  const access = await requireClubManager();
  const client = authClient();
  const fallback = currentMonthInTimeZone(COACH_WORK_DEFAULT_TIMEZONE);
  if (!access.clubId) {
    return {
      available: false,
      message: "Club was not found.",
      timeZone: COACH_WORK_DEFAULT_TIMEZONE,
      year: fallback.year,
      month: fallback.month,
      coaches: [],
    };
  }
  const timeZone = await loadClubTimeZone(client);
  const current = currentMonthInTimeZone(timeZone);
  const coaches = await loadCoaches(client, access.clubId);
  if (!coaches.ok) {
    return {
      available: false,
      message: "Coaches could not be loaded.",
      timeZone,
      year: current.year,
      month: current.month,
      coaches: [],
    };
  }
  return {
    available: true,
    message: null,
    timeZone,
    year: current.year,
    month: current.month,
    coaches: coaches.coaches.map((coach) => ({ id: coach.id, name: coach.name })),
  };
}

async function loadWorkRecords(
  client: UntypedClient,
  clubId: string,
  filters: CoachReportFilters,
  coaches: CompensationPreviewCoach[]
): Promise<
  | { ok: true; records: MonthlyWorkSourceRecord[] }
  | { ok: false; message: string }
> {
  const bounds = monthDateBounds(filters.year, filters.month);
  const coachNames = new Map(coaches.map((coach) => [coach.id, coach.name]));
  const sessionsQuery = await loadPagedRows((from, to) =>
    client
      .from("training_sessions")
      .select("id, session_date, start_time, end_time, group_id")
      .eq("club_id", clubId)
      .gte("session_date", bounds.start)
      .lt("session_date", bounds.endExclusive)
      .order("session_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  if (sessionsQuery.ok === false) return { ok: false, message: sessionsQuery.message };

  const sessionById = new Map<string, { sessionDate: string; label: string; groupId: string | null }>();
  for (const session of sessionsQuery.rows) {
    const id = String(session.id ?? "");
    if (!id) continue;
    const sessionDate = String(session.session_date ?? "");
    sessionById.set(id, {
      sessionDate,
      label: `${sessionDate} ${sliceTimeHm(String(session.start_time ?? ""))}–${sliceTimeHm(String(session.end_time ?? ""))}`,
      groupId: typeof session.group_id === "string" ? session.group_id : null,
    });
  }

  const groupIds = Array.from(
    new Set(
      Array.from(sessionById.values())
        .map((session) => session.groupId)
        .filter((id): id is string => Boolean(id))
    )
  );
  const groupNames = new Map<string, string>();
  for (const groupChunk of chunk(groupIds, QUERY_CHUNK)) {
    const { data } = await client
      .from("groups")
      .select("id, name")
      .eq("club_id", clubId)
      .in("id", groupChunk);
    for (const group of (data ?? []) as Array<Record<string, unknown>>) {
      groupNames.set(String(group.id), String(group.name ?? ""));
    }
  }

  const statusFilter =
    filters.workStatus === "all"
      ? ["approved", "submitted", "rejected"]
      : [filters.workStatus];
  const rawRecords: Array<Record<string, unknown>> = [];
  for (const sessionChunk of chunk(Array.from(sessionById.keys()), QUERY_CHUNK)) {
    const recordsQuery = await loadPagedRows((from, to) => {
      let query = client
        .from("coach_work_records")
        .select(
          "id, club_id, coach_id, training_session_id, work_date, started_at, ended_at, duration_minutes, status, approved_at, rejected_at, rejection_reason"
        )
        .eq("club_id", clubId)
        .in("training_session_id", sessionChunk)
        .in("status", statusFilter)
        .order("id", { ascending: true })
        .range(from, to);
      if (filters.coachId) query = query.eq("coach_id", filters.coachId);
      return query;
    });
    if (recordsQuery.ok === false) return { ok: false, message: recordsQuery.message };
    rawRecords.push(...recordsQuery.rows);
  }

  const fallback = await loadPagedRows((from, to) => {
    let query = client
      .from("coach_work_records")
      .select(
        "id, club_id, coach_id, training_session_id, work_date, started_at, ended_at, duration_minutes, status, approved_at, rejected_at, rejection_reason"
      )
      .eq("club_id", clubId)
      .is("training_session_id", null)
      .gte("work_date", bounds.start)
      .lt("work_date", bounds.endExclusive)
      .in("status", statusFilter)
      .order("id", { ascending: true })
      .range(from, to);
    if (filters.coachId) query = query.eq("coach_id", filters.coachId);
    return query;
  });
  if (fallback.ok === false) return { ok: false, message: fallback.message };
  rawRecords.push(...fallback.rows);

  const records: MonthlyWorkSourceRecord[] = [];
  for (const row of rawRecords) {
    if (
      typeof row.id !== "string" ||
      typeof row.club_id !== "string" ||
      typeof row.coach_id !== "string" ||
      typeof row.work_date !== "string" ||
      typeof row.started_at !== "string" ||
      typeof row.status !== "string" ||
      !isCoachWorkStatus(row.status)
    ) {
      continue;
    }
    if (row.club_id !== clubId) continue;
    const sessionId =
      typeof row.training_session_id === "string" ? row.training_session_id : null;
    const session = sessionId ? sessionById.get(sessionId) : undefined;
    records.push({
      id: row.id,
      clubId: row.club_id,
      coachId: row.coach_id,
      coachName: coachNames.get(row.coach_id) ?? "Coach",
      trainingSessionId: sessionId,
      sessionLabel: session?.label ?? null,
      groupName: session?.groupId ? groupNames.get(session.groupId) || null : null,
      sessionDate: session?.sessionDate ?? null,
      workDate: row.work_date,
      startedAt: row.started_at,
      endedAt: typeof row.ended_at === "string" ? row.ended_at : null,
      durationMinutes:
        row.duration_minutes === null || row.duration_minutes === undefined
          ? null
          : Number(row.duration_minutes),
      status: row.status,
      approvedAt: typeof row.approved_at === "string" ? row.approved_at : null,
      rejectedAt: typeof row.rejected_at === "string" ? row.rejected_at : null,
      rejectionReason:
        typeof row.rejection_reason === "string" ? row.rejection_reason : null,
    });
  }
  return { ok: true as const, records };
}

async function loadPreviewSources(
  client: UntypedClient,
  clubId: string,
  filters: CoachReportFilters,
  coaches: CompensationPreviewCoach[]
): Promise<
  | {
      ok: true;
      coaches: CompensationPreviewCoach[];
      agreements: CompensationPreviewAgreement[];
      records: CompensationPreviewWorkRecord[];
      sessions: CompensationPreviewSession[];
    }
  | { ok: false; message: string }
> {
  const bounds = monthDateBounds(filters.year, filters.month);
  const scoped = filters.coachId
    ? coaches.filter((coach) => coach.id === filters.coachId)
    : coaches;
  const coachIds = scoped.map((coach) => coach.id);
  const agreements: CompensationPreviewAgreement[] = [];
  for (const coachChunk of chunk(coachIds, QUERY_CHUNK)) {
    const agreementsQuery = await loadPagedRows((from, to) =>
      client
        .from("coach_compensation_agreements")
        .select(
          "id, club_id, coach_id, compensation_model, currency, monthly_amount_minor, hourly_rate_minor, per_training_rate_minor, effective_start, effective_end, voided_at"
        )
        .eq("club_id", clubId)
        .in("coach_id", coachChunk)
        .lt("effective_start", bounds.endExclusive)
        .or(`effective_end.is.null,effective_end.gte.${bounds.start}`)
        .order("effective_start", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );
    if (agreementsQuery.ok === false) return { ok: false, message: agreementsQuery.message };
    for (const row of agreementsQuery.rows) {
      if (
        typeof row.id !== "string" ||
        typeof row.club_id !== "string" ||
        typeof row.coach_id !== "string" ||
        typeof row.compensation_model !== "string" ||
        typeof row.currency !== "string" ||
        typeof row.effective_start !== "string" ||
        row.club_id !== clubId
      ) {
        continue;
      }
      const monthly = exactMinorText(row.monthly_amount_minor);
      const hourly = exactMinorText(row.hourly_rate_minor);
      const training = exactMinorText(row.per_training_rate_minor);
      agreements.push({
        id: row.id,
        clubId: row.club_id,
        coachId: row.coach_id,
        model: row.compensation_model,
        currency: row.currency,
        monthlyAmountMinor: monthly !== null && Number.isSafeInteger(Number(monthly)) ? Number(monthly) : null,
        hourlyRateMinor: hourly !== null && Number.isSafeInteger(Number(hourly)) ? Number(hourly) : null,
        perTrainingRateMinor: training !== null && Number.isSafeInteger(Number(training)) ? Number(training) : null,
        effectiveStart: row.effective_start,
        effectiveEnd: typeof row.effective_end === "string" ? row.effective_end : null,
        voidedAt: typeof row.voided_at === "string" ? row.voided_at : null,
      });
    }
  }

  const sessionsQuery = await loadPagedRows((from, to) =>
    client
      .from("training_sessions")
      .select("id, club_id, session_date, start_time, end_time, status, cancelled_at")
      .eq("club_id", clubId)
      .gte("session_date", bounds.start)
      .lt("session_date", bounds.endExclusive)
      .order("session_date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );
  if (sessionsQuery.ok === false) return { ok: false, message: sessionsQuery.message };
  const sessions: CompensationPreviewSession[] = [];
  const sessionById = new Map<string, CompensationPreviewSession>();
  for (const row of sessionsQuery.rows) {
    const id = String(row.id ?? "");
    if (!id || String(row.club_id ?? "") !== clubId) continue;
    const sessionDate = typeof row.session_date === "string" ? row.session_date : null;
    const session: CompensationPreviewSession = {
      id,
      clubId,
      sessionDate,
      status: typeof row.status === "string" ? row.status : null,
      cancelledAt: typeof row.cancelled_at === "string" ? row.cancelled_at : null,
      label: sessionDate
        ? `${sessionDate} ${sliceTimeHm(String(row.start_time ?? ""))}–${sliceTimeHm(String(row.end_time ?? ""))}`
        : null,
    };
    sessions.push(session);
    sessionById.set(id, session);
  }

  const rawRecords: Array<Record<string, unknown>> = [];
  for (const sessionChunk of chunk(Array.from(sessionById.keys()), QUERY_CHUNK)) {
    const recordsQuery = await loadPagedRows((from, to) => {
      let query = client
        .from("coach_work_records")
        .select(
          "id, club_id, coach_id, training_session_id, work_type, work_date, duration_minutes, status"
        )
        .eq("club_id", clubId)
        .in("training_session_id", sessionChunk)
        .order("id", { ascending: true })
        .range(from, to);
      if (filters.coachId) query = query.eq("coach_id", filters.coachId);
      return query;
    });
    if (recordsQuery.ok === false) return { ok: false, message: recordsQuery.message };
    rawRecords.push(...recordsQuery.rows);
  }
  const fallback = await loadPagedRows((from, to) => {
    let query = client
      .from("coach_work_records")
      .select(
        "id, club_id, coach_id, training_session_id, work_type, work_date, duration_minutes, status"
      )
      .eq("club_id", clubId)
      .is("training_session_id", null)
      .gte("work_date", bounds.start)
      .lt("work_date", bounds.endExclusive)
      .order("id", { ascending: true })
      .range(from, to);
    if (filters.coachId) query = query.eq("coach_id", filters.coachId);
    return query;
  });
  if (fallback.ok === false) return { ok: false, message: fallback.message };
  rawRecords.push(...fallback.rows);

  const records: CompensationPreviewWorkRecord[] = [];
  const seen = new Set<string>();
  for (const row of rawRecords) {
    if (
      typeof row.id !== "string" ||
      typeof row.club_id !== "string" ||
      typeof row.coach_id !== "string" ||
      typeof row.work_date !== "string" ||
      typeof row.status !== "string" ||
      row.club_id !== clubId ||
      seen.has(row.id)
    ) {
      continue;
    }
    seen.add(row.id);
    const sessionId =
      typeof row.training_session_id === "string" ? row.training_session_id : null;
    const session = sessionId ? sessionById.get(sessionId) : undefined;
    records.push({
      id: row.id,
      clubId: row.club_id,
      coachId: row.coach_id,
      trainingSessionId: sessionId,
      workType: typeof row.work_type === "string" ? row.work_type : "",
      sessionDate: session?.sessionDate ?? null,
      workDate: row.work_date,
      durationMinutes:
        row.duration_minutes === null || row.duration_minutes === undefined
          ? null
          : Number(row.duration_minutes),
      status: row.status,
      sessionLabel: session?.label ?? null,
    });
  }

  return { ok: true as const, coaches: scoped, agreements, records, sessions };
}

async function loadCompensationRecords(
  client: UntypedClient,
  clubId: string,
  filters: CoachReportFilters,
  coachNames: Map<string, string>
): Promise<
  | { ok: true; records: ApprovedCompensationSource[] }
  | { ok: false; message: string }
> {
  const query = await loadPagedRows((from, to) => {
    let request = client
      .from("coach_compensation_records")
      .select(
        "id, club_id, coach_id, reporting_year, reporting_month, currency, compensation_model, status, version, snapshot, calculation_fingerprint, fixed_minor, hourly_minor, per_training_minor, total_minor, approved_by, approved_at, rejected_by, rejected_at, rejection_reason, supersedes_record_id, superseded_by_record_id, correction_reason, created_at"
      )
      .eq("club_id", clubId)
      .eq("reporting_year", filters.year)
      .eq("reporting_month", filters.month)
      .order("coach_id", { ascending: true })
      .order("version", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
    if (filters.coachId) request = request.eq("coach_id", filters.coachId);
    if (filters.compensationStatus !== "all") {
      request = request.eq("status", filters.compensationStatus);
    }
    return request;
  });
  if (query.ok === false) return { ok: false, message: query.message };

  const profileIds: string[] = [];
  for (const row of query.rows) {
    if (typeof row.approved_by === "string") profileIds.push(row.approved_by);
    if (typeof row.rejected_by === "string") profileIds.push(row.rejected_by);
  }
  const profileNames = await loadProfileNames(client, clubId, profileIds);
  const records: ApprovedCompensationSource[] = [];
  for (const row of query.rows) {
    if (
      typeof row.id !== "string" ||
      typeof row.club_id !== "string" ||
      typeof row.coach_id !== "string" ||
      row.club_id !== clubId
    ) {
      continue;
    }
    const snapshot = row.snapshot && typeof row.snapshot === "object"
      ? (row.snapshot as Record<string, unknown>)
      : null;
    const status = String(row.status ?? "");
    if (
      status !== "draft" &&
      status !== "approved" &&
      status !== "rejected" &&
      status !== "superseded"
    ) {
      continue;
    }
    records.push({
      id: row.id,
      clubId: row.club_id,
      coachId: row.coach_id,
      coachName: coachNames.get(row.coach_id) ?? "Coach",
      year: Number(row.reporting_year),
      month: Number(row.reporting_month),
      currency: String(row.currency ?? ""),
      model: String(row.compensation_model ?? ""),
      status: status as CompensationRecordStatus,
      version: Number(row.version),
      fingerprint: String(row.calculation_fingerprint ?? ""),
      fixedMinor: exactMinorText(snapshot?.fixedMinor ?? row.fixed_minor),
      hourlyMinor: exactMinorText(snapshot?.hourlyMinor ?? row.hourly_minor),
      perTrainingMinor: exactMinorText(snapshot?.perTrainingMinor ?? row.per_training_minor),
      totalMinor: exactMinorText(row.total_minor) ?? "0",
      snapshotTotalMinor: exactMinorText(snapshot?.totalMinor),
      approvedAt: typeof row.approved_at === "string" ? row.approved_at : null,
      approvedByName:
        typeof row.approved_by === "string"
          ? profileNames.get(row.approved_by) ?? null
          : null,
      rejectedAt: typeof row.rejected_at === "string" ? row.rejected_at : null,
      rejectedByName:
        typeof row.rejected_by === "string"
          ? profileNames.get(row.rejected_by) ?? null
          : null,
      rejectionReason:
        typeof row.rejection_reason === "string" ? row.rejection_reason : null,
      correctionReason:
        typeof row.correction_reason === "string" ? row.correction_reason : null,
      supersedesRecordId:
        typeof row.supersedes_record_id === "string" ? row.supersedes_record_id : null,
      supersededByRecordId:
        typeof row.superseded_by_record_id === "string"
          ? row.superseded_by_record_id
          : null,
      createdAt: String(row.created_at ?? ""),
    });
  }
  return { ok: true as const, records };
}

async function loadAudit(
  client: UntypedClient,
  clubId: string,
  records: ApprovedCompensationSource[]
): Promise<
  | { ok: true; events: CompensationAuditSource[] }
  | { ok: false; message: string }
> {
  const coachByRecord = new Map(records.map((record) => [record.id, record.coachName]));
  const events: CompensationAuditSource[] = [];
  for (const idChunk of chunk(records.map((record) => record.id), QUERY_CHUNK)) {
    const query = await loadPagedRows((from, to) =>
      client
        .from("coach_compensation_record_audit")
        .select(
          "id, record_id, action, previous_status, new_status, reason, actor_id, created_at"
        )
        .eq("club_id", clubId)
        .in("record_id", idChunk)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );
    if (query.ok === false) return { ok: false, message: query.message };
    const actorNames = await loadProfileNames(
      client,
      clubId,
      query.rows
        .map((row) => (typeof row.actor_id === "string" ? row.actor_id : ""))
        .filter(Boolean)
    );
    for (const row of query.rows) {
      if (typeof row.id !== "string" || typeof row.record_id !== "string") continue;
      events.push({
        id: row.id,
        recordId: row.record_id,
        coachName: coachByRecord.get(row.record_id) ?? "Coach",
        action: String(row.action ?? ""),
        previousStatus:
          typeof row.previous_status === "string" ? row.previous_status : null,
        newStatus: typeof row.new_status === "string" ? row.new_status : null,
        reason: typeof row.reason === "string" ? row.reason : null,
        actorName:
          typeof row.actor_id === "string"
            ? actorNames.get(row.actor_id) ?? "Manager"
            : "Manager",
        createdAt: String(row.created_at ?? ""),
      });
    }
  }
  events.sort((left, right) => {
    const byTime = left.createdAt.localeCompare(right.createdAt);
    return byTime !== 0 ? byTime : left.id.localeCompare(right.id);
  });
  return { ok: true as const, events };
}

export async function buildCoachReportDocument(input: {
  report?: string;
  year?: string;
  month?: string;
  coach?: string;
  status?: string;
  compensationStatus?: string;
}): Promise<
  | { ok: true; document: CoachReportDocument }
  | { ok: false; status: number; message: string }
> {
  const access = await requireClubManager();
  if (!access.clubId) {
    return { ok: false, status: 403, message: "Club was not found." };
  }
  const client = authClient();
  const timeZone = await loadClubTimeZone(client);
  const current = currentMonthInTimeZone(timeZone);
  const parsed = parseCoachReportFilters(input, current);
  if ("error" in parsed) {
    return { ok: false, status: 400, message: parsed.error };
  }

  const coachesQuery = await loadCoaches(client, access.clubId);
  if (coachesQuery.ok === false) {
    return { ok: false, status: 500, message: coachesQuery.message };
  }
  if (
    parsed.coachId &&
    !coachesQuery.coaches.some((coach) => coach.id === parsed.coachId)
  ) {
    return { ok: false, status: 400, message: "Coach filter is not in this club." };
  }

  const clubName = await loadClubName(client, access.clubId);
  const generatedAt = new Date().toISOString();
  const terminology = await loadClubCoachTerminology();
  const coachNames = new Map(coachesQuery.coaches.map((coach) => [coach.id, coach.name]));

  if (parsed.kind === "individual-work-hours" || parsed.kind === "monthly-work-hours") {
    const loaded = await loadWorkRecords(
      client,
      access.clubId,
      parsed,
      coachesQuery.coaches
    );
    if (loaded.ok === false) return { ok: false, status: 500, message: loaded.message };
    const selected = parsed.coachId
      ? coachesQuery.coaches.find((coach) => coach.id === parsed.coachId)
      : null;
    return {
      ok: true,
      document: buildWorkHoursReport({
        kind: parsed.kind,
        clubId: access.clubId,
        clubName,
        timeZone,
        generatedAt,
        coachName: selected?.name ?? null,
        coachFilePart: selected ? `${selected.name}_${selected.id.slice(0, 8)}` : null,
        records: loaded.records,
        terminology,
        filters: {
          year: parsed.year,
          month: parsed.month,
          coachId: parsed.coachId,
          status: parsed.workStatus,
          page: 1,
        },
      }),
    };
  }

  if (parsed.kind === "compensation-preview") {
    const loaded = await loadPreviewSources(
      client,
      access.clubId,
      parsed,
      coachesQuery.coaches
    );
    if (loaded.ok === false) return { ok: false, status: 500, message: loaded.message };
    const previews = loaded.coaches.map((coach) =>
      calculateCoachCompensationPreview({
        clubId: access.clubId as string,
        year: parsed.year,
        month: parsed.month,
        coach,
        agreements: loaded.agreements,
        records: loaded.records,
        sessions: loaded.sessions,
      })
    );
    const overview = calculateMonthlyCompensationPreview({
      clubId: access.clubId,
      coaches: loaded.coaches,
      agreements: loaded.agreements,
      records: loaded.records,
      sessions: loaded.sessions,
      filters: {
        year: parsed.year,
        month: parsed.month,
        coachId: parsed.coachId,
        status: "all",
        page: 1,
      },
    });
    return {
      ok: true,
      document: buildCompensationPreviewReport({
        clubName,
        timeZone,
        generatedAt,
        year: parsed.year,
        month: parsed.month,
        previews,
        summary: overview.summary,
        terminology,
      }),
    };
  }

  const loaded = await loadCompensationRecords(
    client,
    access.clubId,
    { ...parsed, compensationStatus: "all" },
    coachNames
  );
  if (loaded.ok === false) return { ok: false, status: 500, message: loaded.message };

  if (parsed.kind === "approved-compensation") {
    return {
      ok: true,
      document: buildApprovedCompensationReport({
        clubName,
        timeZone,
        generatedAt,
        year: parsed.year,
        month: parsed.month,
        records: loaded.records,
        statusFilter: parsed.compensationStatus,
        terminology,
      }),
    };
  }

  const audit = await loadAudit(client, access.clubId, loaded.records);
  if (audit.ok === false) return { ok: false, status: 500, message: audit.message };
  return {
    ok: true,
    document: buildCompensationHistoryReport({
      clubName,
      timeZone,
      generatedAt,
      year: parsed.year,
      month: parsed.month,
      records: loaded.records,
      audit: audit.events,
      statusFilter: parsed.compensationStatus,
      terminology,
    }),
  };
}
