"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import {
  COACH_WORK_DEFAULT_TIMEZONE,
  resolveClubTimeZone,
  sliceTimeHm,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { monthDateBounds } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";
import type {
  CompensationPreviewAgreement,
  CompensationPreviewCoach,
  CompensationPreviewSession,
  CompensationPreviewWorkRecord,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";
import {
  COMPENSATION_APPROVAL_AUDIT_LIMIT,
  COMPENSATION_APPROVAL_PAGE_SIZE,
  approvalIsSelfApproval,
  compensationApprovalHref,
  draftMatchesFreshCalculation,
  evaluateDraftEligibility,
  parseCompensationApprovalFilters,
  summarizeCompensationApproval,
  type CompensationApprovalFilters,
  type CompensationRecordStatus,
  type CompensationSnapshot,
} from "@/app/dashboard/coaches/_lib/coach-compensation-approval";

const QUERY_CHUNK = 100;
const PAGE_SIZE = 500;
const MAX_PAGES = 40;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type UntypedClient = {
  from: (table: string) => any;
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

export type CompensationApprovalCoachOption = { id: string; name: string };

export type CompensationApprovalRow = {
  coachId: string;
  coachName: string;
  recordId: string | null;
  model: string | null;
  currency: string | null;
  draftCurrency: string | null;
  approvedCurrency: string | null;
  status: CompensationRecordStatus | "none";
  draftMinor: number | null;
  approvedMinor: number | null;
  lastAction: string | null;
  version: number | null;
};

export type CompensationApprovalWorkspace = {
  available: boolean;
  message: string | null;
  timeZone: string;
  coaches: CompensationApprovalCoachOption[];
  filters: CompensationApprovalFilters;
  rows: CompensationApprovalRow[];
  rowTotal: number;
  pageCount: number;
  summary: ReturnType<typeof summarizeCompensationApproval>;
};

export type CompensationApprovalAuditRow = {
  id: string;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  reason: string | null;
  actorId: string;
  createdAt: string;
  relatedRecordId: string | null;
};

export type CompensationApprovalDetail = {
  id: string;
  coachId: string;
  coachName: string;
  beneficiaryProfileId: string | null;
  year: number;
  month: number;
  currency: string;
  model: string;
  status: CompensationRecordStatus;
  version: number;
  totalMinor: number;
  fixedMinor: number | null;
  hourlyMinor: number | null;
  perTrainingMinor: number | null;
  snapshot: CompensationSnapshot;
  fingerprint: string;
  stale: boolean;
  selfApprovalBlocked: boolean;
  createdAt: string;
  createdBy: string;
  approvedAt: string | null;
  approvedBy: string | null;
  rejectedAt: string | null;
  rejectedBy: string | null;
  rejectionReason: string | null;
  supersedesRecordId: string | null;
  supersededByRecordId: string | null;
  correctionReason: string | null;
  history: Array<{
    id: string;
    version: number;
    status: CompensationRecordStatus;
    totalMinor: number;
    currency: string;
    createdAt: string;
  }>;
  audit: CompensationApprovalAuditRow[];
};

export type CompensationApprovalDetailWorkspace = {
  available: boolean;
  message: string | null;
  filters: CompensationApprovalFilters;
  detail: CompensationApprovalDetail | null;
};

export type CompensationApprovalActionResult = {
  ok: boolean;
  message: string;
  recordId?: string;
};

function authClient(): UntypedClient {
  return getMembersAuthClient() as unknown as UntypedClient;
}

function schemaMissing(message: string | undefined) {
  return Boolean(
    message &&
      /coach_compensation_records|coach_compensation_agreements|coach_work_records|schema cache|does not exist/i.test(
        message
      )
  );
}

function safeMinor(value: unknown) {
  if (value === null || value === undefined) return null;
  const minor = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(minor) ? minor : null;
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
    if (batch.length < PAGE_SIZE) return { ok: true, rows };
  }
  return { ok: false, message: "Monthly compensation approval exceeded the bounded load limit." };
}

async function loadTimeZone(client: UntypedClient) {
  const { data } = await client.rpc("get_coach_compensation_club_defaults");
  const payload = data as { ok?: boolean; timezone?: string } | null;
  if (payload?.ok && payload.timezone) {
    return resolveClubTimeZone(payload.timezone);
  }
  return COACH_WORK_DEFAULT_TIMEZONE;
}

type LoadedSources = {
  coaches: Array<CompensationPreviewCoach & { profileId: string | null }>;
  agreements: CompensationPreviewAgreement[];
  records: CompensationPreviewWorkRecord[];
  sessions: CompensationPreviewSession[];
};

async function loadSources(
  client: UntypedClient,
  clubId: string,
  year: number,
  month: number,
  coachId: string | null
): Promise<{ ok: true; sources: LoadedSources } | { ok: false; message: string }> {
  const bounds = monthDateBounds(year, month);
  const coachesQuery = await loadPagedRows((from, to) => {
    let query = client
      .from("coaches")
      .select("id, club_id, first_name, last_name, profile_id")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
    if (coachId) query = query.eq("id", coachId);
    return query;
  });
  if (!coachesQuery.ok) return { ok: false, message: "Coaches could not be loaded." };

  const coaches = coachesQuery.rows
    .map((row) => ({
      id: String(row.id ?? ""),
      clubId: String(row.club_id ?? ""),
      name: coachName(row),
      profileId: typeof row.profile_id === "string" ? row.profile_id : null,
    }))
    .filter((coach) => coach.id && coach.clubId === clubId);
  const coachIds = coaches.map((coach) => coach.id);
  const coachNames = new Map(coaches.map((coach) => [coach.id, coach.name]));

  const agreements: CompensationPreviewAgreement[] = [];
  for (const coachChunk of chunk(coachIds, QUERY_CHUNK)) {
    if (coachChunk.length === 0) continue;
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
    if (!agreementsQuery.ok) {
      return { ok: false, message: "Compensation agreements could not be loaded." };
    }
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
      agreements.push({
        id: row.id,
        clubId: row.club_id,
        coachId: row.coach_id,
        model: row.compensation_model,
        currency: row.currency,
        monthlyAmountMinor: safeMinor(row.monthly_amount_minor),
        hourlyRateMinor: safeMinor(row.hourly_rate_minor),
        perTrainingRateMinor: safeMinor(row.per_training_rate_minor),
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
  if (!sessionsQuery.ok) return { ok: false, message: "Training sessions could not be loaded." };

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
        .select("id, club_id, coach_id, training_session_id, work_type, work_date, duration_minutes, status")
        .eq("club_id", clubId)
        .in("training_session_id", sessionChunk)
        .order("id", { ascending: true })
        .range(from, to);
      if (coachId) query = query.eq("coach_id", coachId);
      return query;
    });
    if (!recordsQuery.ok) return { ok: false, message: "Work records could not be loaded." };
    rawRecords.push(...recordsQuery.rows);
  }

  const fallback = await loadPagedRows((from, to) => {
    let query = client
      .from("coach_work_records")
      .select("id, club_id, coach_id, training_session_id, work_type, work_date, duration_minutes, status")
      .eq("club_id", clubId)
      .is("training_session_id", null)
      .gte("work_date", bounds.start)
      .lt("work_date", bounds.endExclusive)
      .order("id", { ascending: true })
      .range(from, to);
    if (coachId) query = query.eq("coach_id", coachId);
    return query;
  });
  if (!fallback.ok) return { ok: false, message: "Work records could not be loaded." };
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
    const sessionId = typeof row.training_session_id === "string" ? row.training_session_id : null;
    const session = sessionId ? sessionById.get(sessionId) : undefined;
    records.push({
      id: row.id,
      clubId: row.club_id,
      coachId: row.coach_id,
      trainingSessionId: sessionId,
      workType: typeof row.work_type === "string" ? row.work_type : sessionId ? "TRAINING" : "OTHER",
      sessionDate: session?.sessionDate ?? null,
      workDate: row.work_date,
      durationMinutes:
        row.duration_minutes === null || row.duration_minutes === undefined
          ? null
          : Number(row.duration_minutes),
      status: row.status,
      sessionLabel: session?.label ?? coachNames.get(row.coach_id) ?? null,
    });
  }

  return { ok: true, sources: { coaches, agreements, records, sessions } };
}

function rpcMessage(data: unknown, fallback: string) {
  const payload = data as { ok?: boolean; message?: string; record_id?: string; code?: string } | null;
  if (payload?.ok) {
    return { ok: true, message: "Saved.", recordId: payload.record_id };
  }
  return {
    ok: false,
    message: payload?.message || fallback,
    recordId: payload?.record_id,
  };
}

function hashedFingerprint(canonical: string) {
  return createHash("sha256").update(canonical).digest("hex");
}

function freshMatchesStored(
  storedFingerprint: string,
  storedTotalMinor: number,
  fresh: ReturnType<typeof evaluateDraftEligibility>
) {
  if (fresh.ok === false) return false;
  return draftMatchesFreshCalculation(storedFingerprint, storedTotalMinor, {
    ...fresh,
    fingerprint: hashedFingerprint(fresh.fingerprint),
  });
}

function revalidateApproval(recordId?: string) {
  revalidatePath("/dashboard/coaches/compensation/approval");
  if (recordId) revalidatePath(`/dashboard/coaches/compensation/approval/${recordId}`);
}

export async function getMonthlyCompensationApproval(input: {
  year?: string;
  month?: string;
  coach?: string;
  status?: string;
  page?: string;
}): Promise<CompensationApprovalWorkspace> {
  const access = await requireClubManager();
  const client = authClient();
  const timeZone = access.clubId ? await loadTimeZone(client) : COACH_WORK_DEFAULT_TIMEZONE;
  const filters = parseCompensationApprovalFilters(input, timeZone);
  if (filters.coachId && !UUID_RE.test(filters.coachId)) filters.coachId = null;

  const empty: CompensationApprovalWorkspace = {
    available: false,
    message: "Monthly compensation approval is not available until the C5c database migration is applied.",
    timeZone,
    coaches: [],
    filters,
    rows: [],
    rowTotal: 0,
    pageCount: 1,
    summary: summarizeCompensationApproval([]),
  };

  if (!access.clubId) return { ...empty, message: "Club was not found." };

  const probe = await client.from("coach_compensation_records").select("id").limit(1);
  if (probe.error && schemaMissing(probe.error.message)) return empty;

  const loaded = await loadSources(client, access.clubId, filters.year, filters.month, null);
  if (loaded.ok === false) return { ...empty, available: true, message: loaded.message };

  const recordsQuery = await loadPagedRows((from, to) =>
    client
      .from("coach_compensation_records")
      .select(
        "id, coach_id, currency, compensation_model, status, version, total_minor, created_at, approved_at, rejected_at, superseded_at"
      )
      .eq("club_id", access.clubId)
      .eq("reporting_year", filters.year)
      .eq("reporting_month", filters.month)
      .order("version", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to)
  );
  if (recordsQuery.ok === false) {
    return { ...empty, message: recordsQuery.message };
  }

  const recordsByCoach = new Map<string, Array<Record<string, unknown>>>();
  for (const row of recordsQuery.rows) {
    const coachId = String(row.coach_id ?? "");
    const list = recordsByCoach.get(coachId) ?? [];
    list.push(row);
    recordsByCoach.set(coachId, list);
  }

  const allRows: CompensationApprovalRow[] = loaded.sources.coaches.map((coach) => {
    const records = recordsByCoach.get(coach.id) ?? [];
    const active =
      records.find((row) => row.status === "draft") ??
      records.find((row) => row.status === "approved") ??
      null;
    const approved = records.find((row) => row.status === "approved") ?? null;
    const draft = records.find((row) => row.status === "draft") ?? null;
    const latest = records[0] ?? null;
    const historical =
      filters.status === "rejected" || filters.status === "superseded"
        ? records.find((row) => row.status === filters.status) ?? null
        : null;
    const shown = historical ?? active ?? latest;
    const status = historical
      ? (historical.status as CompensationRecordStatus)
      : ((active?.status as CompensationRecordStatus | undefined) ?? "none");
    return {
      coachId: coach.id,
      coachName: coach.name,
      recordId: typeof shown?.id === "string" ? String(shown.id) : null,
      model: typeof shown?.compensation_model === "string" ? String(shown.compensation_model) : null,
      currency: typeof shown?.currency === "string" ? String(shown.currency) : null,
      draftCurrency: typeof draft?.currency === "string" ? String(draft.currency) : null,
      approvedCurrency: typeof approved?.currency === "string" ? String(approved.currency) : null,
      status,
      draftMinor: draft ? safeMinor(draft.total_minor) : null,
      approvedMinor: approved ? safeMinor(approved.total_minor) : null,
      lastAction:
        typeof latest?.status === "string"
          ? `${latest.status}${latest.approved_at || latest.rejected_at || latest.superseded_at || latest.created_at ? "" : ""}`
          : null,
      version: typeof shown?.version === "number" ? Number(shown.version) : null,
    };
  });

  const filtered = allRows.filter((row) => {
    if (filters.coachId && row.coachId !== filters.coachId) return false;
    if (filters.status === "all") return true;
    if (filters.status === "none") return row.status === "none";
    if (filters.status === "rejected" || filters.status === "superseded") {
      return (recordsByCoach.get(row.coachId) ?? []).some((record) => record.status === filters.status);
    }
    return row.status === filters.status;
  });

  const summary = summarizeCompensationApproval(
    loaded.sources.coaches
      .filter((coach) => !filters.coachId || coach.id === filters.coachId)
      .map((coach) => {
        const records = recordsByCoach.get(coach.id) ?? [];
        const draft = records.find((row) => row.status === "draft") ?? null;
        const approved = records.find((row) => row.status === "approved") ?? null;
        return {
          status: draft ? "draft" : approved ? "approved" : "none",
          currency:
            typeof (draft ?? approved)?.currency === "string"
              ? String((draft ?? approved)?.currency)
              : null,
          draftCurrency: typeof draft?.currency === "string" ? String(draft.currency) : null,
          approvedCurrency: typeof approved?.currency === "string" ? String(approved.currency) : null,
          draftMinor: draft ? safeMinor(draft.total_minor) : null,
          approvedMinor: approved ? safeMinor(approved.total_minor) : null,
        };
      })
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / COMPENSATION_APPROVAL_PAGE_SIZE));
  const page = Math.min(filters.page, pageCount);
  const start = (page - 1) * COMPENSATION_APPROVAL_PAGE_SIZE;

  return {
    available: true,
    message: null,
    timeZone,
    coaches: loaded.sources.coaches.map((coach) => ({ id: coach.id, name: coach.name })),
    filters: { ...filters, page },
    rows: filtered.slice(start, start + COMPENSATION_APPROVAL_PAGE_SIZE),
    rowTotal: filtered.length,
    pageCount,
    summary,
  };
}

async function freshEligibility(
  client: UntypedClient,
  clubId: string,
  coachId: string,
  year: number,
  month: number,
  timeZone: string
) {
  const loaded = await loadSources(client, clubId, year, month, coachId);
  if (loaded.ok === false) return { ok: false as const, message: loaded.message };
  const coach = loaded.sources.coaches.find((item) => item.id === coachId);
  if (!coach) return { ok: false as const, message: "Coach was not found." };
  return {
    ok: true as const,
    coach,
    eligibility: evaluateDraftEligibility({
      clubId,
      year,
      month,
      timeZone,
      coach,
      agreements: loaded.sources.agreements,
      records: loaded.sources.records,
      sessions: loaded.sources.sessions,
    }),
  };
}

export async function generateCompensationDraftAction(input: {
  coachId: string;
  year: number;
  month: number;
}): Promise<CompensationApprovalActionResult> {
  const access = await requireClubManager();
  if (!access.clubId) return { ok: false, message: "Club was not found." };
  if (!UUID_RE.test(input.coachId)) return { ok: false, message: "Coach was not found." };
  if (!Number.isInteger(input.year) || !Number.isInteger(input.month)) {
    return { ok: false, message: "Reporting month is invalid." };
  }

  const client = authClient();
  const timeZone = await loadTimeZone(client);
  const fresh = await freshEligibility(
    client,
    access.clubId,
    input.coachId,
    input.year,
    input.month,
    timeZone
  );
  if (fresh.ok === false) return { ok: false, message: fresh.message };
  if (fresh.eligibility.ok === false) {
    return { ok: false, message: fresh.eligibility.message };
  }

  const snapshot = fresh.eligibility.snapshot;
  const fingerprint = hashedFingerprint(fresh.eligibility.fingerprint);
  const { data, error } = await client.rpc("generate_coach_compensation_draft", {
    p_coach_id: input.coachId,
    p_reporting_year: input.year,
    p_reporting_month: input.month,
    p_currency: snapshot.currency,
    p_compensation_model: snapshot.model,
    p_snapshot: snapshot,
    p_calculation_fingerprint: fingerprint,
    p_fixed_minor: snapshot.fixedMinor,
    p_hourly_minor: snapshot.hourlyMinor,
    p_per_training_minor: snapshot.perTrainingMinor,
    p_total_minor: snapshot.totalMinor,
  });
  if (error) return { ok: false, message: "Draft could not be generated." };
  const result = rpcMessage(data, "Draft could not be generated.");
  if (result.ok) revalidateApproval(result.recordId);
  return result.ok
    ? { ok: true, message: "Draft generated.", recordId: result.recordId }
    : result;
}

export async function getCompensationApprovalDetail(
  recordId: string,
  input: { year?: string; month?: string; coach?: string; status?: string; page?: string }
): Promise<CompensationApprovalDetailWorkspace> {
  const access = await requireClubManager();
  const client = authClient();
  const timeZone = access.clubId ? await loadTimeZone(client) : COACH_WORK_DEFAULT_TIMEZONE;
  const filters = parseCompensationApprovalFilters(input, timeZone);
  const empty: CompensationApprovalDetailWorkspace = {
    available: false,
    message: "Compensation record was not found.",
    filters,
    detail: null,
  };
  if (!access.clubId || !UUID_RE.test(recordId)) return empty;

  const { data, error } = await client
    .from("coach_compensation_records")
    .select("*")
    .eq("club_id", access.clubId)
    .eq("id", recordId)
    .maybeSingle();
  if (error || !data) {
    return {
      ...empty,
      available: !schemaMissing(error?.message),
      message: schemaMissing(error?.message)
        ? "Monthly compensation approval is not available until the C5c database migration is applied."
        : "Compensation record was not found.",
    };
  }

  const row = data as Record<string, unknown>;
  const coachId = String(row.coach_id ?? "");
  const year = Number(row.reporting_year);
  const month = Number(row.reporting_month);
  const coachQuery = await client
    .from("coaches")
    .select("id, first_name, last_name, profile_id")
    .eq("club_id", access.clubId)
    .eq("id", coachId)
    .maybeSingle();
  const coachRow = (coachQuery.data ?? {}) as Record<string, unknown>;

  const fresh = await freshEligibility(client, access.clubId, coachId, year, month, timeZone);
  const stale =
    row.status === "draft" &&
    (fresh.ok === false ||
      !freshMatchesStored(
        String(row.calculation_fingerprint ?? ""),
        Number(row.total_minor),
        fresh.eligibility
      ));

  const historyQuery = await client
    .from("coach_compensation_records")
    .select("id, version, status, total_minor, currency, created_at")
    .eq("club_id", access.clubId)
    .eq("coach_id", coachId)
    .eq("reporting_year", year)
    .eq("reporting_month", month)
    .order("version", { ascending: true })
    .order("id", { ascending: true });

  const historyIds = ((historyQuery.data ?? []) as Array<Record<string, unknown>>).map((item) =>
    String(item.id)
  );

  const auditQuery =
    historyIds.length === 0
      ? { data: [], error: null }
      : await client
          .from("coach_compensation_record_audit")
          .select("id, action, previous_status, new_status, reason, actor_id, created_at, related_record_id, record_id")
          .eq("club_id", access.clubId)
          .in("record_id", historyIds)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(COMPENSATION_APPROVAL_AUDIT_LIMIT);

  return {
    available: true,
    message: null,
    filters,
    detail: {
      id: String(row.id),
      coachId,
      coachName: coachName(coachRow),
      beneficiaryProfileId: typeof coachRow.profile_id === "string" ? coachRow.profile_id : null,
      year,
      month,
      currency: String(row.currency ?? ""),
      model: String(row.compensation_model ?? ""),
      status: row.status as CompensationRecordStatus,
      version: Number(row.version),
      totalMinor: Number(row.total_minor),
      fixedMinor: safeMinor(row.fixed_minor),
      hourlyMinor: safeMinor(row.hourly_minor),
      perTrainingMinor: safeMinor(row.per_training_minor),
      snapshot: row.snapshot as CompensationSnapshot,
      fingerprint: String(row.calculation_fingerprint ?? ""),
      stale,
      selfApprovalBlocked: approvalIsSelfApproval(
        access.user.id,
        typeof coachRow.profile_id === "string" ? coachRow.profile_id : null
      ),
      createdAt: String(row.created_at ?? ""),
      createdBy: String(row.created_by ?? ""),
      approvedAt: typeof row.approved_at === "string" ? row.approved_at : null,
      approvedBy: typeof row.approved_by === "string" ? row.approved_by : null,
      rejectedAt: typeof row.rejected_at === "string" ? row.rejected_at : null,
      rejectedBy: typeof row.rejected_by === "string" ? row.rejected_by : null,
      rejectionReason: typeof row.rejection_reason === "string" ? row.rejection_reason : null,
      supersedesRecordId: typeof row.supersedes_record_id === "string" ? row.supersedes_record_id : null,
      supersededByRecordId:
        typeof row.superseded_by_record_id === "string" ? row.superseded_by_record_id : null,
      correctionReason: typeof row.correction_reason === "string" ? row.correction_reason : null,
      history: ((historyQuery.data ?? []) as Array<Record<string, unknown>>).map((item) => ({
        id: String(item.id),
        version: Number(item.version),
        status: item.status as CompensationRecordStatus,
        totalMinor: Number(item.total_minor),
        currency: String(item.currency ?? ""),
        createdAt: String(item.created_at ?? ""),
      })),
      audit: ((auditQuery.data ?? []) as Array<Record<string, unknown>>)
        .map((item) => ({
          id: String(item.id),
          action: String(item.action ?? ""),
          previousStatus: typeof item.previous_status === "string" ? item.previous_status : null,
          newStatus: typeof item.new_status === "string" ? item.new_status : null,
          reason: typeof item.reason === "string" ? item.reason : null,
          actorId: String(item.actor_id ?? ""),
          createdAt: String(item.created_at ?? ""),
          relatedRecordId: typeof item.related_record_id === "string" ? item.related_record_id : null,
        })),
    },
  };
}

export async function approveCompensationDraftAction(
  recordId: string
): Promise<CompensationApprovalActionResult> {
  const access = await requireClubManager();
  if (!access.clubId || !UUID_RE.test(recordId)) {
    return { ok: false, message: "Compensation record was not found." };
  }
  const client = authClient();
  const { data, error } = await client
    .from("coach_compensation_records")
    .select("id, coach_id, reporting_year, reporting_month, status, calculation_fingerprint, total_minor")
    .eq("club_id", access.clubId)
    .eq("id", recordId)
    .maybeSingle();
  if (error || !data) return { ok: false, message: "Compensation record was not found." };
  const row = data as Record<string, unknown>;
  if (row.status !== "draft") return { ok: false, message: "Only a draft can be approved." };

  const timeZone = await loadTimeZone(client);
  const fresh = await freshEligibility(
    client,
    access.clubId,
    String(row.coach_id),
    Number(row.reporting_year),
    Number(row.reporting_month),
    timeZone
  );
  if (
    fresh.ok === false ||
    !freshMatchesStored(
      String(row.calculation_fingerprint ?? ""),
      Number(row.total_minor),
      fresh.eligibility
    )
  ) {
    const stale = await client.rpc("approve_coach_compensation_draft", {
      p_record_id: recordId,
      p_expected_fingerprint: "stale-calculation-fingerprint",
    });
    const payload = stale.data as { message?: string } | null;
    return {
      ok: false,
      message:
        payload?.message ||
        "This draft is stale because the calculation sources changed. Generate a new draft.",
    };
  }

  const approved = await client.rpc("approve_coach_compensation_draft", {
    p_record_id: recordId,
    p_expected_fingerprint: String(row.calculation_fingerprint),
  });
  if (approved.error) return { ok: false, message: "Compensation could not be approved." };
  const result = rpcMessage(approved.data, "Compensation could not be approved.");
  if (result.ok) revalidateApproval(recordId);
  return result.ok ? { ok: true, message: "Compensation approved.", recordId } : result;
}

export async function rejectCompensationDraftAction(input: {
  recordId: string;
  reason: string;
}): Promise<CompensationApprovalActionResult> {
  await requireClubManager();
  if (!UUID_RE.test(input.recordId)) return { ok: false, message: "Compensation record was not found." };
  const client = authClient();
  const { data, error } = await client.rpc("reject_coach_compensation_draft", {
    p_record_id: input.recordId,
    p_reason: input.reason,
  });
  if (error) return { ok: false, message: "Draft could not be rejected." };
  const result = rpcMessage(data, "Draft could not be rejected.");
  if (result.ok) revalidateApproval(input.recordId);
  return result.ok ? { ok: true, message: "Draft rejected.", recordId: input.recordId } : result;
}

export async function requestCompensationCorrectionAction(input: {
  recordId: string;
  reason: string;
  confirmed: boolean;
}): Promise<CompensationApprovalActionResult> {
  const access = await requireClubManager();
  if (!access.clubId || !UUID_RE.test(input.recordId)) {
    return { ok: false, message: "Compensation record was not found." };
  }
  if (!input.confirmed) {
    return { ok: false, message: "Confirm that this correction replaces the approved amount." };
  }

  const client = authClient();
  const { data, error } = await client
    .from("coach_compensation_records")
    .select("id, coach_id, reporting_year, reporting_month, status, currency")
    .eq("club_id", access.clubId)
    .eq("id", input.recordId)
    .maybeSingle();
  if (error || !data) return { ok: false, message: "Compensation record was not found." };
  const row = data as Record<string, unknown>;
  if (row.status !== "approved") {
    return { ok: false, message: "Only approved compensation can be corrected." };
  }

  const timeZone = await loadTimeZone(client);
  const fresh = await freshEligibility(
    client,
    access.clubId,
    String(row.coach_id),
    Number(row.reporting_year),
    Number(row.reporting_month),
    timeZone
  );
  if (fresh.ok === false) return { ok: false, message: fresh.message };
  if (fresh.eligibility.ok === false) return { ok: false, message: fresh.eligibility.message };

  const snapshot = fresh.eligibility.snapshot;
  const fingerprint = hashedFingerprint(fresh.eligibility.fingerprint);
  const correction = await client.rpc("request_coach_compensation_correction", {
    p_record_id: input.recordId,
    p_reason: input.reason,
    p_confirmed: true,
    p_snapshot: snapshot,
    p_calculation_fingerprint: fingerprint,
    p_currency: snapshot.currency,
    p_compensation_model: snapshot.model,
    p_fixed_minor: snapshot.fixedMinor,
    p_hourly_minor: snapshot.hourlyMinor,
    p_per_training_minor: snapshot.perTrainingMinor,
    p_total_minor: snapshot.totalMinor,
  });
  if (correction.error) return { ok: false, message: "Correction could not be requested." };
  const result = rpcMessage(correction.data, "Correction could not be requested.");
  if (result.ok) revalidateApproval(result.recordId);
  return result.ok
    ? { ok: true, message: "Replacement draft created.", recordId: result.recordId }
    : result;
}

export async function compensationApprovalReturnHref(filters: CompensationApprovalFilters) {
  return compensationApprovalHref(filters);
}
