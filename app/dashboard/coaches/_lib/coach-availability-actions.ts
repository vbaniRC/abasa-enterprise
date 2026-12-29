"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import { COACH_AVAILABILITY_PAGE_SIZE } from "@/app/dashboard/coaches/_lib/coach-availability";
import { coachAvailabilityMessages } from "@/app/dashboard/coaches/_lib/coach-availability-i18n";

type UntypedClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

function client() {
  return getMembersAuthClient() as unknown as UntypedClient;
}

function asRecord(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

export async function getCoachAvailabilityContext() {
  await requireClubManager();
  const { data, error } = await client().rpc("get_coach_availability_context");
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return {
      ok: false as const,
      message: coachAvailabilityMessages().empty,
      timezone: "Europe/Zagreb",
    };
  }
  return {
    ok: true as const,
    timezone: String(payload.timezone ?? "Europe/Zagreb"),
  };
}

export async function listCoachAvailabilityOverview(input: {
  weekStart?: string;
  coachId?: string;
  status?: string;
  page?: string;
}) {
  await requireClubManager();
  const page = Math.max(Number(input.page || "1") || 1, 1);
  const { data, error } = await client().rpc("list_coach_availability_overview", {
    p_week_start: input.weekStart || null,
    p_coach_id: input.coachId || null,
    p_status: input.status || "all",
    p_page: page,
    p_page_size: COACH_AVAILABILITY_PAGE_SIZE,
  });
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return {
      ok: false as const,
      message:
        typeof payload?.message === "string"
          ? payload.message
          : "Availability could not be loaded.",
    };
  }
  return { ok: true as const, payload };
}

export async function getCoachAvailabilityDetail(coachId: string, weekStart?: string) {
  await requireClubManager();
  const { data, error } = await client().rpc("get_coach_availability", {
    p_coach_id: coachId,
    p_week_start: weekStart || null,
  });
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return {
      ok: false as const,
      message:
        typeof payload?.message === "string"
          ? payload.message
          : "Availability could not be loaded.",
    };
  }
  return { ok: true as const, payload };
}

export async function listCoachAvailabilityHistory(coachId: string, page = 1) {
  await requireClubManager();
  const { data, error } = await client().rpc("list_coach_availability_history", {
    p_coach_id: coachId,
    p_page: page,
    p_page_size: COACH_AVAILABILITY_PAGE_SIZE,
  });
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return { ok: false as const, message: "Availability history could not be loaded." };
  }
  return { ok: true as const, payload };
}

export async function saveCoachWeeklyAvailabilityAction(input: {
  coachId: string;
  effectiveStart: string;
  effectiveEnd: string;
  intervals: Array<{ weekday: number; start_time: string; end_time: string }>;
}) {
  await requireClubManager();
  const { data, error } = await client().rpc("save_coach_weekly_availability", {
    p_coach_id: input.coachId,
    p_effective_start: input.effectiveStart,
    p_effective_end: input.effectiveEnd || null,
    p_intervals: input.intervals,
  });
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return {
      ok: false as const,
      message:
        typeof payload?.message === "string"
          ? payload.message
          : "Weekly availability could not be saved.",
    };
  }
  revalidatePath("/dashboard/coaches/availability");
  revalidatePath(`/dashboard/coaches/${input.coachId}`);
  return { ok: true as const, message: "Weekly availability saved." };
}

export async function createCoachUnavailabilityAction(input: {
  coachId: string;
  category: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  fullDay: boolean;
  note: string;
}) {
  await requireClubManager();
  const { data, error } = await client().rpc("create_coach_unavailability", {
    p_coach_id: input.coachId,
    p_category: input.category,
    p_start_date: input.startDate,
    p_start_time: input.fullDay ? null : input.startTime,
    p_end_date: input.endDate,
    p_end_time: input.fullDay ? null : input.endTime,
    p_full_day: input.fullDay,
    p_note: input.note || null,
  });
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return {
      ok: false as const,
      message:
        typeof payload?.message === "string"
          ? payload.message
          : "Unavailability could not be saved.",
    };
  }
  revalidatePath("/dashboard/coaches/availability");
  revalidatePath(`/dashboard/coaches/${input.coachId}`);
  return { ok: true as const, message: "Unavailability saved." };
}

export async function cancelCoachUnavailabilityAction(
  coachId: string,
  unavailabilityId: string
) {
  await requireClubManager();
  const { data, error } = await client().rpc("cancel_coach_unavailability", {
    p_unavailability_id: unavailabilityId,
  });
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return {
      ok: false as const,
      message:
        typeof payload?.message === "string"
          ? payload.message
          : "Unavailability could not be cancelled.",
    };
  }
  revalidatePath("/dashboard/coaches/availability");
  revalidatePath(`/dashboard/coaches/${coachId}`);
  return { ok: true as const, message: "Unavailability cancelled." };
}

export async function previewCoachAssignmentAvailability(
  sessionId: string,
  profileId: string
) {
  await requireClubManager();
  const { data, error } = await client().rpc(
    "preview_training_session_coach_availability",
    {
      p_session_id: sessionId,
      p_profile_id: profileId,
    }
  );
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return { ok: false as const, message: "Availability could not be checked." };
  }
  return { ok: true as const, payload };
}

export async function previewSubstituteAvailability(
  sessionId: string,
  substituteCoachId: string
) {
  await requireClubManager();
  const { data, error } = await client().rpc(
    "preview_training_session_substitute_availability",
    {
      p_session_id: sessionId,
      p_substitute_coach_id: substituteCoachId,
    }
  );
  const payload = asRecord(data);
  if (error || payload?.ok !== true) {
    return { ok: false as const, message: "Availability could not be checked." };
  }
  return { ok: true as const, payload };
}
