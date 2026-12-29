"use server";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import {
  COACH_WORK_DEFAULT_TIMEZONE,
  isCoachWorkStatus,
  resolveClubTimeZone,
  sliceTimeHm,
} from "@/app/dashboard/coaches/_lib/coach-work-hours";
import {
  aggregateMonthlyWorkHours,
  monthDateBounds,
  parseMonthlyWorkFilters,
  type MonthlyWorkFilters,
  type MonthlyWorkOverview,
  type MonthlyWorkSourceRecord,
} from "@/app/dashboard/coaches/_lib/coach-work-hours-monthly";

const QUERY_CHUNK = 100;
/** Stay below PostgREST max_rows so a full page is not a silent truncation. */
const PAGE_SIZE = 500;
const MAX_PAGES = 40;

export type MonthlyCoachOption = {
  id: string;
  name: string;
};

export type MonthlyWorkHoursWorkspace = {
  available: boolean;
  message: string | null;
  timeZone: string;
  coaches: MonthlyCoachOption[];
  overview: MonthlyWorkOverview;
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
      /coach_work_records|schema cache|does not exist/i.test(message)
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

function emptyOverview(filters: MonthlyWorkFilters): MonthlyWorkOverview {
  return aggregateMonthlyWorkHours([], "none", filters);
}

function chunk<T>(items: T[], size: number) {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
}

function coachName(row: Record<string, unknown>) {
  return `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim() || "Coach";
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
    message: "Monthly work hours exceeded the bounded load limit.",
  };
}

export async function getMonthlyWorkHoursOverview(input: {
  year?: string;
  month?: string;
  coach?: string;
  status?: string;
  page?: string;
}): Promise<MonthlyWorkHoursWorkspace> {
  const access = await requireClubManager();
  const client = authClient();
  const fallbackFilters = parseMonthlyWorkFilters(input, COACH_WORK_DEFAULT_TIMEZONE);
  const unavailable: MonthlyWorkHoursWorkspace = {
    available: false,
    message:
      "Work hours are not available until the C4a database migration is applied.",
    timeZone: COACH_WORK_DEFAULT_TIMEZONE,
    coaches: [],
    overview: emptyOverview(fallbackFilters),
  };

  if (!access.clubId) {
    return { ...unavailable, message: "Club was not found." };
  }

  if (!(await probeWorkHoursSchema(client))) {
    return unavailable;
  }

  const timeZone = await loadClubTimeZone(client);
  const filters = parseMonthlyWorkFilters(input, timeZone);
  if (filters.coachId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(filters.coachId)) {
    filters.coachId = null;
  }
  const bounds = monthDateBounds(filters.year, filters.month);
  const clubId = access.clubId;

  const coachesQuery = await loadPagedRows((from, to) =>
    client
      .from("coaches")
      .select("id, first_name, last_name")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (!coachesQuery.ok) {
    return {
      ...unavailable,
      timeZone,
      message: "Coaches could not be loaded.",
      overview: emptyOverview(filters),
    };
  }

  const coachOptions = coachesQuery.rows
    .map((row) => ({
      id: String(row.id ?? ""),
      name: coachName(row),
    }))
    .filter((coach) => coach.id)
    .sort((left, right) =>
      left.name.localeCompare(right.name, "en", { sensitivity: "base" })
    );
  const coachNames = new Map(coachOptions.map((coach) => [coach.id, coach.name]));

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

  if (!sessionsQuery.ok) {
    return {
      ...unavailable,
      timeZone,
      coaches: coachOptions,
      message: "Training sessions could not be loaded.",
      overview: emptyOverview(filters),
    };
  }

  const sessions = sessionsQuery.rows;
  const sessionById = new Map<
    string,
    {
      sessionDate: string;
      label: string;
      groupId: string | null;
    }
  >();
  for (const session of sessions) {
    const id = String(session.id ?? "");
    if (!id) {
      continue;
    }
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
    const { data: groups } = await client
      .from("groups")
      .select("id, name")
      .eq("club_id", clubId)
      .in("id", groupChunk);
    for (const group of (groups ?? []) as Array<Record<string, unknown>>) {
      groupNames.set(String(group.id), String(group.name ?? ""));
    }
  }

  const statusFilter =
    filters.status === "all"
      ? ["approved", "submitted", "rejected"]
      : [filters.status];

  const rawRecords: Array<Record<string, unknown>> = [];
  const sessionIds = Array.from(sessionById.keys());
  for (const sessionChunk of chunk(sessionIds, QUERY_CHUNK)) {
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
      if (filters.coachId) {
        query = query.eq("coach_id", filters.coachId);
      }
      return query;
    });
    if (!recordsQuery.ok) {
      return {
        ...unavailable,
        timeZone,
        coaches: coachOptions,
        message: "Work records could not be loaded.",
        overview: emptyOverview(filters),
      };
    }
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
    if (filters.coachId) {
      query = query.eq("coach_id", filters.coachId);
    }
    return query;
  });
  if (!fallback.ok) {
    return {
      ...unavailable,
      timeZone,
      coaches: coachOptions,
      message: "Work records could not be loaded.",
      overview: emptyOverview(filters),
    };
  }
  rawRecords.push(...fallback.rows);

  const source: MonthlyWorkSourceRecord[] = [];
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
    const sessionId =
      typeof row.training_session_id === "string" ? row.training_session_id : null;
    const session = sessionId ? sessionById.get(sessionId) : undefined;
    source.push({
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

  return {
    available: true,
    message: null,
    timeZone,
    coaches: coachOptions,
    overview: aggregateMonthlyWorkHours(source, clubId, filters),
  };
}
