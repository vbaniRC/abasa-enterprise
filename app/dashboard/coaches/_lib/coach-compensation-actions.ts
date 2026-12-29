"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import {
  agreementStatus,
  coachCompensationStatus,
  parseCompensationAgreement,
  type CompensationAgreementStatus,
} from "@/app/dashboard/coaches/_lib/coach-compensation";

const PAGE_SIZE = 50;
const QUERY_PAGE = 500;
const MAX_QUERY_PAGES = 20;

export type CompensationAgreementView = {
  id: string;
  coachId: string;
  model: string;
  currency: string;
  monthlyAmountMinor: number | null;
  hourlyRateMinor: number | null;
  perTrainingRateMinor: number | null;
  effectiveStart: string;
  effectiveEnd: string | null;
  adminNote: string | null;
  voidedAt: string | null;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  status: CompensationAgreementStatus;
};

export type CompensationAuditView = {
  id: string;
  agreementId: string;
  action: string;
  actorId: string;
  createdAt: string;
  beforeValues: Record<string, unknown> | null;
  afterValues: Record<string, unknown> | null;
};

export type CompensationOverviewRow = {
  coachId: string;
  coachName: string;
  status: CompensationAgreementStatus;
  current: CompensationAgreementView | null;
  scheduled: CompensationAgreementView | null;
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
      /coach_compensation_agreements|schema cache|does not exist/i.test(message)
  );
}

function mapAgreement(
  row: Record<string, unknown>,
  today: string
): CompensationAgreementView | null {
  if (
    typeof row.id !== "string" ||
    typeof row.coach_id !== "string" ||
    typeof row.compensation_model !== "string" ||
    typeof row.currency !== "string" ||
    typeof row.effective_start !== "string"
  ) {
    return null;
  }

  const view = {
    id: row.id,
    coachId: row.coach_id,
    model: row.compensation_model,
    currency: row.currency,
    monthlyAmountMinor:
      row.monthly_amount_minor === null || row.monthly_amount_minor === undefined
        ? null
        : Number(row.monthly_amount_minor),
    hourlyRateMinor:
      row.hourly_rate_minor === null || row.hourly_rate_minor === undefined
        ? null
        : Number(row.hourly_rate_minor),
    perTrainingRateMinor:
      row.per_training_rate_minor === null ||
      row.per_training_rate_minor === undefined
        ? null
        : Number(row.per_training_rate_minor),
    effectiveStart: row.effective_start,
    effectiveEnd: typeof row.effective_end === "string" ? row.effective_end : null,
    adminNote: typeof row.admin_note === "string" ? row.admin_note : null,
    voidedAt: typeof row.voided_at === "string" ? row.voided_at : null,
    createdAt: typeof row.created_at === "string" ? row.created_at : "",
    createdBy: typeof row.created_by === "string" ? row.created_by : "",
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : "",
    updatedBy: typeof row.updated_by === "string" ? row.updated_by : "",
    status: "not_configured" as CompensationAgreementStatus,
  };
  view.status = agreementStatus(view, today);
  return view;
}

async function loadPagedAgreements(
  client: UntypedClient,
  clubId: string,
  coachIds: string[]
) {
  const rows: Array<Record<string, unknown>> = [];
  for (let page = 0; page < MAX_QUERY_PAGES; page += 1) {
    const from = page * QUERY_PAGE;
    const query = await client
      .from("coach_compensation_agreements")
      .select(
        "id, coach_id, compensation_model, currency, monthly_amount_minor, hourly_rate_minor, per_training_rate_minor, effective_start, effective_end, admin_note, voided_at, created_at, created_by, updated_at, updated_by"
      )
      .eq("club_id", clubId)
      .in("coach_id", coachIds)
      .order("effective_start", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + QUERY_PAGE - 1);

    if (query.error) {
      return { error: query.error.message as string, rows: [] as Array<Record<string, unknown>> };
    }

    const batch = (query.data ?? []) as Array<Record<string, unknown>>;
    rows.push(...batch);
    if (batch.length < QUERY_PAGE) {
      return { error: null, rows };
    }
  }

  return {
    error: "Compensation agreements exceeded the safe page limit.",
    rows: [] as Array<Record<string, unknown>>,
  };
}

async function loadDefaults(client: UntypedClient) {
  const { data, error } = await client.rpc("get_coach_compensation_club_defaults");
  const payload = data as {
    ok?: boolean;
    timezone?: string;
    default_currency?: string | null;
    today?: string;
    message?: string;
  } | null;
  if (error || !payload?.ok || !payload.today) {
    return null;
  }
  return {
    timeZone: payload.timezone || "Europe/Zagreb",
    defaultCurrency: payload.default_currency ?? null,
    today: payload.today,
  };
}

export async function getCompensationOverview(pageInput?: string) {
  const access = await requireClubManager();
  const client = authClient();
  const page = Math.max(1, Number(pageInput) || 1);

  if (!access.clubId) {
    return {
      available: false,
      message: "Club was not found.",
      rows: [] as CompensationOverviewRow[],
      page,
      pageCount: 1,
      today: "",
      defaultCurrency: null as string | null,
    };
  }

  const probe = await client
    .from("coach_compensation_agreements")
    .select("id")
    .limit(1);
  if (probe.error && schemaMissing(probe.error.message)) {
    return {
      available: false,
      message:
        "Compensation configuration is not available until the C5a database migration is applied.",
      rows: [],
      page,
      pageCount: 1,
      today: "",
      defaultCurrency: null,
    };
  }

  const defaults = await loadDefaults(client);
  if (!defaults) {
    return {
      available: false,
      message: "Compensation configuration could not be loaded.",
      rows: [],
      page,
      pageCount: 1,
      today: "",
      defaultCurrency: null,
    };
  }

  const from = (page - 1) * PAGE_SIZE;
  const coachesQuery = await client
    .from("coaches")
    .select("id, first_name, last_name", { count: "exact" })
    .eq("club_id", access.clubId)
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .order("id", { ascending: true })
    .range(from, from + PAGE_SIZE - 1);

  if (coachesQuery.error) {
    return {
      available: false,
      message: "Coaches could not be loaded.",
      rows: [],
      page,
      pageCount: 1,
      today: defaults.today,
      defaultCurrency: defaults.defaultCurrency,
    };
  }

  const coaches = (coachesQuery.data ?? []) as Array<Record<string, unknown>>;
  const coachIds = coaches.map((coach) => String(coach.id));
  const agreementsByCoach = new Map<string, CompensationAgreementView[]>();

  if (coachIds.length > 0) {
    const agreementsQuery = await loadPagedAgreements(
      client,
      access.clubId,
      coachIds
    );

    if (agreementsQuery.error) {
      return {
        available: false,
        message: "Compensation agreements could not be loaded.",
        rows: [],
        page,
        pageCount: 1,
        today: defaults.today,
        defaultCurrency: defaults.defaultCurrency,
      };
    }

    for (const row of agreementsQuery.rows) {
      const agreement = mapAgreement(row, defaults.today);
      if (!agreement) continue;
      const list = agreementsByCoach.get(agreement.coachId) ?? [];
      list.push(agreement);
      agreementsByCoach.set(agreement.coachId, list);
    }
  }

  const rows = coaches.map((coach) => {
    const coachId = String(coach.id);
    const agreements = agreementsByCoach.get(coachId) ?? [];
    const current =
      agreements.find((agreement) => agreement.status === "active") ?? null;
    const scheduled =
      agreements.find((agreement) => agreement.status === "scheduled") ?? null;
    return {
      coachId,
      coachName: `${coach.first_name ?? ""} ${coach.last_name ?? ""}`.trim(),
      status: coachCompensationStatus(agreements, defaults.today),
      current,
      scheduled,
    };
  });

  const total = coachesQuery.count ?? rows.length;
  return {
    available: true,
    message: null,
    rows,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    today: defaults.today,
    defaultCurrency: defaults.defaultCurrency,
  };
}

export async function getCoachCompensationDetail(coachId: string) {
  const access = await requireClubManager();
  const client = authClient();

  if (!access.clubId) {
    return { available: false, message: "Club was not found." };
  }

  const defaults = await loadDefaults(client);
  if (!defaults) {
    return {
      available: false,
      message:
        "Compensation configuration is not available until the C5a database migration is applied.",
    };
  }

  const coachQuery = await client
    .from("coaches")
    .select("id, first_name, last_name")
    .eq("club_id", access.clubId)
    .eq("id", coachId)
    .maybeSingle();

  if (coachQuery.error || !coachQuery.data) {
    return { available: false, message: "Coach was not found." };
  }

  const agreementsQuery = await loadPagedAgreements(client, access.clubId, [coachId]);

  if (agreementsQuery.error) {
    return { available: false, message: "Compensation history could not be loaded." };
  }

  const agreements = agreementsQuery.rows
    .map((row) => mapAgreement(row, defaults.today))
    .filter((row): row is CompensationAgreementView => Boolean(row));

  const auditQuery = await client
    .from("coach_compensation_audit")
    .select("id, agreement_id, action, actor_id, created_at, before_values, after_values")
    .eq("club_id", access.clubId)
    .eq("coach_id", coachId)
    .order("created_at", { ascending: false })
    .limit(100);

  const audit = ((auditQuery.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => ({
      id: String(row.id ?? ""),
      agreementId: String(row.agreement_id ?? ""),
      action: String(row.action ?? ""),
      actorId: String(row.actor_id ?? ""),
      createdAt: typeof row.created_at === "string" ? row.created_at : "",
      beforeValues:
        row.before_values && typeof row.before_values === "object"
          ? (row.before_values as Record<string, unknown>)
          : null,
      afterValues:
        row.after_values && typeof row.after_values === "object"
          ? (row.after_values as Record<string, unknown>)
          : null,
    })
  );

  const coach = coachQuery.data as Record<string, unknown>;
  return {
    available: true,
    message: null,
    coachId,
    coachName: `${coach.first_name ?? ""} ${coach.last_name ?? ""}`.trim(),
    today: defaults.today,
    timeZone: defaults.timeZone,
    defaultCurrency: defaults.defaultCurrency,
    agreements,
    audit,
  };
}

function rpcMessage(data: unknown, fallback: string) {
  const payload = data as { ok?: boolean; message?: string } | null;
  if (payload?.ok) {
    return { ok: true, message: "Saved." };
  }
  return { ok: false, message: payload?.message || fallback };
}

export async function createCompensationAgreementAction(formData: FormData) {
  await requireClubManager();
  const client = authClient();

  let parsed;
  try {
    parsed = parseCompensationAgreement({
      coachId: String(formData.get("coachId") ?? ""),
      model: String(formData.get("model") ?? ""),
      currency: String(formData.get("currency") ?? ""),
      monthlyAmount: String(formData.get("monthlyAmount") ?? ""),
      hourlyRate: String(formData.get("hourlyRate") ?? ""),
      perTrainingRate: String(formData.get("perTrainingRate") ?? ""),
      useMonthly: formData.get("useMonthly") === "on",
      useHourly: formData.get("useHourly") === "on",
      usePerTraining: formData.get("usePerTraining") === "on",
      effectiveStart: String(formData.get("effectiveStart") ?? ""),
      effectiveEnd: String(formData.get("effectiveEnd") ?? ""),
      adminNote: String(formData.get("adminNote") ?? ""),
    });
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Invalid agreement.",
    };
  }

  const { data, error } = await client.rpc("create_coach_compensation_agreement", {
    p_coach_id: parsed.coachId,
    p_compensation_model: parsed.model,
    p_currency: parsed.currency,
    p_monthly_amount_minor: parsed.monthlyAmountMinor,
    p_hourly_rate_minor: parsed.hourlyRateMinor,
    p_per_training_rate_minor: parsed.perTrainingRateMinor,
    p_effective_start: parsed.effectiveStart,
    p_effective_end: parsed.effectiveEnd,
    p_admin_note: parsed.adminNote,
  });

  if (error) {
    return { ok: false, message: error.message || "Agreement could not be saved." };
  }

  revalidatePath("/dashboard/coaches/compensation");
  revalidatePath(`/dashboard/coaches/compensation/${parsed.coachId}`);
  return rpcMessage(data, "Agreement could not be saved.");
}

export async function endCompensationAgreementAction(formData: FormData) {
  await requireClubManager();
  const client = authClient();
  const agreementId = String(formData.get("agreementId") ?? "");
  const coachId = String(formData.get("coachId") ?? "");
  const effectiveEnd = String(formData.get("effectiveEnd") ?? "");

  const { data, error } = await client.rpc("end_coach_compensation_agreement", {
    p_agreement_id: agreementId,
    p_effective_end: effectiveEnd,
  });
  if (error) {
    return { ok: false, message: error.message || "Agreement could not be ended." };
  }
  revalidatePath("/dashboard/coaches/compensation");
  revalidatePath(`/dashboard/coaches/compensation/${coachId}`);
  return rpcMessage(data, "Agreement could not be ended.");
}

export async function voidCompensationAgreementAction(formData: FormData) {
  await requireClubManager();
  const client = authClient();
  const agreementId = String(formData.get("agreementId") ?? "");
  const coachId = String(formData.get("coachId") ?? "");

  const { data, error } = await client.rpc(
    "void_scheduled_coach_compensation_agreement",
    { p_agreement_id: agreementId }
  );
  if (error) {
    return { ok: false, message: error.message || "Agreement could not be voided." };
  }
  revalidatePath("/dashboard/coaches/compensation");
  revalidatePath(`/dashboard/coaches/compensation/${coachId}`);
  return rpcMessage(data, "Agreement could not be voided.");
}
