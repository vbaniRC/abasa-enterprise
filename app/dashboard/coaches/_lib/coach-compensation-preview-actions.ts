"use server";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import {
  COACH_WORK_DEFAULT_TIMEZONE,
  resolveClubTimeZone,
  sliceTimeHm,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import { monthDateBounds } from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";
import {
  calculateCoachCompensationPreview,
  calculateMonthlyCompensationPreview,
  paginateCompensationPreviewDetail,
  parseCompensationPreviewFilters,
  type CompensationPreviewAgreement,
  type CompensationPreviewCoach,
  type CompensationPreviewDetail,
  type CompensationPreviewFilters,
  type CompensationPreviewOverview,
  type CompensationPreviewSession,
  type CompensationPreviewWorkRecord,
} from "@/app/dashboard/coaches/_lib/coach-compensation-preview";

const QUERY_CHUNK = 100;
/** Stay below PostgREST max_rows so a full page is not a silent truncation. */
const PAGE_SIZE = 500;
const MAX_PAGES = 40;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CompensationPreviewCoachOption = {
  id: string;
  name: string;
};

export type CompensationPreviewWorkspace = {
  available: boolean;
  message: string | null;
  timeZone: string;
  coaches: CompensationPreviewCoachOption[];
  overview: CompensationPreviewOverview;
};

export type CompensationPreviewDetailWorkspace = {
  available: boolean;
  message: string | null;
  timeZone: string;
  coachName: string | null;
  detail: CompensationPreviewDetail | null;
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
      /coach_compensation_agreements|coach_work_records|schema cache|does not exist/i.test(
        message
      )
  );
}

function safeMinor(value: unknown) {
  if (value === null || value === undefined) {
    return null;
  }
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
    if (error) {
      return { ok: false, message: error.message };
    }
    const batch = (data ?? []) as Array<Record<string, unknown>>;
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) {
      return { ok: true, rows };
    }
  }

  return {
    ok: false,
    message: "Monthly compensation preview exceeded the bounded load limit.",
  };
}

async function loadDefaults(client: UntypedClient) {
  const { data, error } = await client.rpc("get_coach_compensation_club_defaults");
  const payload = data as {
    ok?: boolean;
    timezone?: string;
    today?: string;
  } | null;
  if (error || !payload?.ok || !payload.today) {
    const fallback = await client.rpc("get_coach_work_club_timezone");
    if (typeof fallback.data === "string" && fallback.data.trim()) {
      return {
        timeZone: resolveClubTimeZone(fallback.data),
        today: null as string | null,
      };
    }
    return {
      timeZone: COACH_WORK_DEFAULT_TIMEZONE,
      today: null as string | null,
    };
  }
  return {
    timeZone: resolveClubTimeZone(payload.timezone || COACH_WORK_DEFAULT_TIMEZONE),
    today: payload.today,
  };
}

function emptyOverview(
  filters: CompensationPreviewFilters
): CompensationPreviewOverview {
  return calculateMonthlyCompensationPreview({
    clubId: "none",
    coaches: [],
    agreements: [],
    records: [],
    sessions: [],
    filters,
  });
}

async function probeSchemas(client: UntypedClient) {
  const agreements = await client
    .from("coach_compensation_agreements")
    .select("id")
    .limit(1);
  if (agreements.error && schemaMissing(agreements.error.message)) {
    return false;
  }
  const records = await client.from("coach_work_records").select("id").limit(1);
  if (records.error && schemaMissing(records.error.message)) {
    return false;
  }
  return true;
}

type LoadedPreviewSources = {
  coaches: CompensationPreviewCoach[];
  coachOptions: CompensationPreviewCoachOption[];
  agreements: CompensationPreviewAgreement[];
  records: CompensationPreviewWorkRecord[];
  sessions: CompensationPreviewSession[];
};

async function loadPreviewSources(
  client: UntypedClient,
  clubId: string,
  filters: CompensationPreviewFilters
): Promise<{ ok: true; sources: LoadedPreviewSources } | { ok: false; message: string }> {
  const bounds = monthDateBounds(filters.year, filters.month);

  const coachesQuery = await loadPagedRows((from, to) => {
    let query = client
      .from("coaches")
      .select("id, club_id, first_name, last_name")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
    if (filters.coachId) {
      query = query.eq("id", filters.coachId);
    }
    return query;
  });
  if (!coachesQuery.ok) {
    return { ok: false, message: "Coaches could not be loaded." };
  }

  const coaches = coachesQuery.rows
    .map((row) => ({
      id: String(row.id ?? ""),
      clubId: String(row.club_id ?? ""),
      name: coachName(row),
    }))
    .filter((coach) => coach.id && coach.clubId === clubId);
  const coachOptions = coaches
    .map((coach) => ({ id: coach.id, name: coach.name }))
    .sort((left, right) =>
      left.name.localeCompare(right.name, "en", { sensitivity: "base" })
    );
  const coachNames = new Map(coaches.map((coach) => [coach.id, coach.name]));
  const coachIds = coaches.map((coach) => coach.id);

  const agreements: CompensationPreviewAgreement[] = [];
  if (coachIds.length > 0) {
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
          typeof row.effective_start !== "string"
        ) {
          continue;
        }
        if (row.club_id !== clubId) {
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
  if (!sessionsQuery.ok) {
    return { ok: false, message: "Training sessions could not be loaded." };
  }

  const sessions: CompensationPreviewSession[] = [];
  const sessionById = new Map<string, CompensationPreviewSession>();
  for (const row of sessionsQuery.rows) {
    const id = String(row.id ?? "");
    if (!id || String(row.club_id ?? "") !== clubId) {
      continue;
    }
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
  const sessionIds = Array.from(sessionById.keys());
  for (const sessionChunk of chunk(sessionIds, QUERY_CHUNK)) {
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
      if (filters.coachId) {
        query = query.eq("coach_id", filters.coachId);
      }
      return query;
    });
    if (!recordsQuery.ok) {
      return { ok: false, message: "Work records could not be loaded." };
    }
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
    if (filters.coachId) {
      query = query.eq("coach_id", filters.coachId);
    }
    return query;
  });
  if (!fallback.ok) {
    return { ok: false, message: "Work records could not be loaded." };
  }
  rawRecords.push(...fallback.rows);

  const records: CompensationPreviewWorkRecord[] = [];
  const seen = new Set<string>();
  for (const row of rawRecords) {
    if (
      typeof row.id !== "string" ||
      typeof row.club_id !== "string" ||
      typeof row.coach_id !== "string" ||
      typeof row.work_date !== "string" ||
      typeof row.status !== "string"
    ) {
      continue;
    }
    if (row.club_id !== clubId || seen.has(row.id)) {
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
      workType:
        typeof row.work_type === "string"
          ? row.work_type
          : sessionId
            ? "TRAINING"
            : "OTHER",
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

  return {
    ok: true,
    sources: {
      coaches,
      coachOptions,
      agreements,
      records,
      sessions,
    },
  };
}

export async function getMonthlyCompensationPreview(input: {
  year?: string;
  month?: string;
  coach?: string;
  status?: string;
  page?: string;
}): Promise<CompensationPreviewWorkspace> {
  const access = await requireClubManager();
  const client = authClient();
  const fallbackFilters = parseCompensationPreviewFilters(
    input,
    COACH_WORK_DEFAULT_TIMEZONE
  );
  const unavailable: CompensationPreviewWorkspace = {
    available: false,
    message:
      "Monthly compensation preview is not available until the C4a and C5a database migrations are applied.",
    timeZone: COACH_WORK_DEFAULT_TIMEZONE,
    coaches: [],
    overview: emptyOverview(fallbackFilters),
  };

  if (!access.clubId) {
    return { ...unavailable, message: "Club was not found." };
  }

  if (!(await probeSchemas(client))) {
    return unavailable;
  }

  const defaults = await loadDefaults(client);
  const filters = parseCompensationPreviewFilters(input, defaults.timeZone);
  if (filters.coachId && !UUID_RE.test(filters.coachId)) {
    filters.coachId = null;
  }

  const loaded = await loadPreviewSources(client, access.clubId, {
    ...filters,
    coachId: null,
  });
  if (loaded.ok === false) {
    return {
      ...unavailable,
      timeZone: defaults.timeZone,
      message: loaded.message,
      overview: emptyOverview(filters),
    };
  }

  return {
    available: true,
    message: null,
    timeZone: defaults.timeZone,
    coaches: loaded.sources.coachOptions,
    overview: calculateMonthlyCompensationPreview({
      clubId: access.clubId,
      coaches: loaded.sources.coaches,
      agreements: loaded.sources.agreements,
      records: loaded.sources.records,
      sessions: loaded.sources.sessions,
      filters,
    }),
  };
}

export async function getCoachMonthlyCompensationPreview(
  coachId: string,
  input: {
    year?: string;
    month?: string;
    page?: string;
  }
): Promise<CompensationPreviewDetailWorkspace> {
  const access = await requireClubManager();
  const client = authClient();
  const unavailable: CompensationPreviewDetailWorkspace = {
    available: false,
    message:
      "Monthly compensation preview is not available until the C4a and C5a database migrations are applied.",
    timeZone: COACH_WORK_DEFAULT_TIMEZONE,
    coachName: null,
    detail: null,
  };

  if (!access.clubId) {
    return { ...unavailable, message: "Club was not found." };
  }
  if (!UUID_RE.test(coachId)) {
    return { ...unavailable, message: "Coach was not found." };
  }
  if (!(await probeSchemas(client))) {
    return unavailable;
  }

  const defaults = await loadDefaults(client);
  const filters = parseCompensationPreviewFilters(
    { ...input, coach: coachId, status: "all" },
    defaults.timeZone
  );
  filters.coachId = coachId;

  const loaded = await loadPreviewSources(client, access.clubId, filters);
  if (loaded.ok === false) {
    return {
      ...unavailable,
      timeZone: defaults.timeZone,
      message: loaded.message,
    };
  }

  const coach = loaded.sources.coaches.find((item) => item.id === coachId);
  if (!coach) {
    return {
      ...unavailable,
      timeZone: defaults.timeZone,
      message: "Coach was not found.",
    };
  }

  const preview = calculateCoachCompensationPreview({
    clubId: access.clubId,
    year: filters.year,
    month: filters.month,
    coach,
    agreements: loaded.sources.agreements,
    records: loaded.sources.records,
    sessions: loaded.sources.sessions,
  });

  return {
    available: true,
    message: null,
    timeZone: defaults.timeZone,
    coachName: coach.name,
    detail: paginateCompensationPreviewDetail(preview, filters),
  };
}
