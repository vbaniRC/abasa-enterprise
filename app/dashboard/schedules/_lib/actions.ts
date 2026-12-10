"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import {
  compareScheduleTimes,
  normalizeScheduleTimeInput,
} from "@/app/dashboard/schedules/_lib/time";
import type { ScheduleActionResult } from "@/app/dashboard/schedules/_lib/types";
import { isWeekday } from "@/app/dashboard/schedules/_lib/weekday";

const scheduleIdSchema = z.string().uuid("Invalid schedule.");
const uuidSchema = z.string().uuid();

const notesSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || null);

const scheduleFieldsSchema = z
  .object({
    group_id: z.string().uuid("Select a valid group."),
    location_id: z.string().uuid("Select a valid location."),
    weekday: z
      .string()
      .trim()
      .transform((value, ctx) => {
        if (!/^\d+$/.test(value)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Select a valid weekday.",
          });
          return z.NEVER;
        }

        const parsed = Number(value);
        if (!isWeekday(parsed)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Weekday must be Monday through Sunday.",
          });
          return z.NEVER;
        }

        return parsed;
      }),
    start_time: z
      .string()
      .trim()
      .min(1, "Start time is required.")
      .transform((value, ctx) => {
        const normalized = normalizeScheduleTimeInput(value);
        if (!normalized) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Start time must use HH:MM format.",
          });
          return z.NEVER;
        }
        return normalized;
      }),
    end_time: z
      .string()
      .trim()
      .min(1, "End time is required.")
      .transform((value, ctx) => {
        const normalized = normalizeScheduleTimeInput(value);
        if (!normalized) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "End time must use HH:MM format.",
          });
          return z.NEVER;
        }
        return normalized;
      }),
    notes: notesSchema,
  })
  .superRefine((value, ctx) => {
    if (compareScheduleTimes(value.start_time, value.end_time) >= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end_time"],
        message: "End time must be after start time.",
      });
    }
  });

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseScheduleFields(formData: FormData) {
  return scheduleFieldsSchema.safeParse({
    group_id: getString(formData, "group_id"),
    location_id: getString(formData, "location_id"),
    weekday: getString(formData, "weekday"),
    start_time: getString(formData, "start_time"),
    end_time: getString(formData, "end_time"),
    notes: getString(formData, "notes"),
  });
}

function revalidateSchedulePaths(scheduleId?: string) {
  revalidatePath("/dashboard/schedules");
  revalidatePath("/dashboard/schedule");

  if (scheduleId) {
    revalidatePath(`/dashboard/schedules/${scheduleId}`);
    revalidatePath(`/dashboard/schedules/${scheduleId}/edit`);
    revalidatePath(`/dashboard/schedule/${scheduleId}`);
  }
}

async function requireSchedulesManager(): Promise<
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
    console.error("[schedules] profile permission lookup failed", {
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
      message: "You do not have permission to manage schedules.",
    };
  }

  return { ok: true, supabase, clubId };
}

async function assertClubGroup(
  supabase: Awaited<ReturnType<typeof requireUserClubId>>["supabase"],
  clubId: string,
  groupId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data, error } = await supabase
    .from("groups")
    .select("id")
    .eq("id", groupId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    console.error("[schedules] group validation failed", {
      clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to verify the selected group." };
  }

  if (!data) {
    return { ok: false, message: "Selected group was not found for this club." };
  }

  return { ok: true };
}

async function assertClubLocation(
  supabase: Awaited<ReturnType<typeof requireUserClubId>>["supabase"],
  clubId: string,
  locationId: string,
  options: {
    requireActive: boolean;
    allowInactiveLocationId?: string | null;
  }
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data, error } = await supabase
    .from("locations")
    .select("id, active")
    .eq("id", locationId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    console.error("[schedules] location validation failed", {
      clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to verify the selected location." };
  }

  if (!data) {
    return {
      ok: false,
      message: "Selected location was not found for this club.",
    };
  }

  const preservingCurrentInactive =
    !data.active &&
    options.allowInactiveLocationId != null &&
    options.allowInactiveLocationId === locationId;

  if (options.requireActive && !data.active && !preservingCurrentInactive) {
    return {
      ok: false,
      message: "Selected location must be active.",
    };
  }

  return { ok: true };
}

async function findExactActiveDuplicate(
  supabase: Awaited<ReturnType<typeof requireUserClubId>>["supabase"],
  input: {
    clubId: string;
    groupId: string;
    locationId: string;
    weekday: number;
    startTime: string;
    endTime: string;
    excludeScheduleId?: string;
  }
): Promise<{ ok: true } | { ok: false; message: string }> {
  let query = supabase
    .from("schedule")
    .select("id")
    .eq("club_id", input.clubId)
    .eq("group_id", input.groupId)
    .eq("location_id", input.locationId)
    .eq("weekday", input.weekday)
    .eq("start_time", input.startTime)
    .eq("end_time", input.endTime)
    .eq("active", true)
    .limit(1);

  if (input.excludeScheduleId) {
    query = query.neq("id", input.excludeScheduleId);
  }

  const { data, error } = await query.maybeSingle();

  if (error && error.code !== "PGRST116") {
    console.error("[schedules] duplicate lookup failed", {
      clubId: input.clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to verify schedule uniqueness." };
  }

  if (data) {
    return {
      ok: false,
      message:
        "An active schedule with the same group, location, day and time already exists.",
    };
  }

  return { ok: true };
}

function isUniqueViolation(error: { code?: string } | null) {
  return error?.code === "23505";
}

export async function createScheduleAction(
  _previousState: ScheduleActionResult,
  formData: FormData
): Promise<ScheduleActionResult> {
  const parsed = parseScheduleFields(formData);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form fields.",
    };
  }

  const auth = await requireSchedulesManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const groupCheck = await assertClubGroup(
    auth.supabase,
    auth.clubId,
    parsed.data.group_id
  );
  if (groupCheck.ok === false) {
    return groupCheck;
  }

  const locationCheck = await assertClubLocation(
    auth.supabase,
    auth.clubId,
    parsed.data.location_id,
    { requireActive: true }
  );
  if (locationCheck.ok === false) {
    return locationCheck;
  }

  const duplicateCheck = await findExactActiveDuplicate(auth.supabase, {
    clubId: auth.clubId,
    groupId: parsed.data.group_id,
    locationId: parsed.data.location_id,
    weekday: parsed.data.weekday,
    startTime: parsed.data.start_time,
    endTime: parsed.data.end_time,
  });
  if (duplicateCheck.ok === false) {
    return duplicateCheck;
  }

  const { data, error } = await auth.supabase
    .from("schedule")
    .insert({
      club_id: auth.clubId,
      group_id: parsed.data.group_id,
      location_id: parsed.data.location_id,
      weekday: parsed.data.weekday,
      start_time: parsed.data.start_time,
      end_time: parsed.data.end_time,
      notes: parsed.data.notes,
      coach_id: null,
      active: true,
    })
    .select("id")
    .single();

  if (error) {
    if (isUniqueViolation(error)) {
      return {
        ok: false,
        message:
          "An active schedule with the same group, location, day and time already exists.",
      };
    }

    console.error("[create-schedule] insert failed", {
      clubId: auth.clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to create the schedule." };
  }

  if (!data?.id || !uuidSchema.safeParse(data.id).success) {
    revalidateSchedulePaths();
    redirect("/dashboard/schedules");
  }

  revalidateSchedulePaths(data.id);
  redirect(`/dashboard/schedules/${data.id}`);
}

export async function updateScheduleAction(
  scheduleId: string,
  _previousState: ScheduleActionResult,
  formData: FormData
): Promise<ScheduleActionResult> {
  const parsedId = scheduleIdSchema.safeParse(scheduleId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid schedule." };
  }

  const parsed = parseScheduleFields(formData);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form fields.",
    };
  }

  const auth = await requireSchedulesManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { data: existing, error: existingError } = await auth.supabase
    .from("schedule")
    .select("id, location_id, coach_id, active")
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[update-schedule] lookup failed", {
      clubId: auth.clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the schedule." };
  }

  if (!existing) {
    return { ok: false, message: "Schedule not found." };
  }

  const groupCheck = await assertClubGroup(
    auth.supabase,
    auth.clubId,
    parsed.data.group_id
  );
  if (groupCheck.ok === false) {
    return groupCheck;
  }

  const changingLocation = parsed.data.location_id !== existing.location_id;
  const locationCheck = await assertClubLocation(
    auth.supabase,
    auth.clubId,
    parsed.data.location_id,
    {
      requireActive: changingLocation || existing.active,
      allowInactiveLocationId: existing.location_id,
    }
  );
  if (locationCheck.ok === false) {
    return locationCheck;
  }

  if (existing.active) {
    const duplicateCheck = await findExactActiveDuplicate(auth.supabase, {
      clubId: auth.clubId,
      groupId: parsed.data.group_id,
      locationId: parsed.data.location_id,
      weekday: parsed.data.weekday,
      startTime: parsed.data.start_time,
      endTime: parsed.data.end_time,
      excludeScheduleId: parsedId.data,
    });
    if (duplicateCheck.ok === false) {
      return duplicateCheck;
    }
  }

  const { error: updateError } = await auth.supabase
    .from("schedule")
    .update({
      group_id: parsed.data.group_id,
      location_id: parsed.data.location_id,
      weekday: parsed.data.weekday,
      start_time: parsed.data.start_time,
      end_time: parsed.data.end_time,
      notes: parsed.data.notes,
      // Preserve any legacy coach_id; never clear accidentally.
      coach_id: existing.coach_id,
    })
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId);

  if (updateError) {
    if (isUniqueViolation(updateError)) {
      return {
        ok: false,
        message:
          "An active schedule with the same group, location, day and time already exists.",
      };
    }

    console.error("[update-schedule] update failed", {
      clubId: auth.clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to update the schedule." };
  }

  revalidateSchedulePaths(parsedId.data);
  redirect(`/dashboard/schedules/${parsedId.data}`);
}

export async function deactivateScheduleAction(
  scheduleId: string,
  _previousState: ScheduleActionResult = { ok: false, message: "" }
): Promise<ScheduleActionResult> {
  const parsedId = scheduleIdSchema.safeParse(scheduleId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid schedule." };
  }

  const auth = await requireSchedulesManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { data: existing, error: existingError } = await auth.supabase
    .from("schedule")
    .select("id, active")
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[deactivate-schedule] lookup failed", {
      clubId: auth.clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the schedule." };
  }

  if (!existing) {
    return { ok: false, message: "Schedule not found." };
  }

  if (!existing.active) {
    return { ok: true, message: "Schedule is already inactive." };
  }

  const { error: updateError } = await auth.supabase
    .from("schedule")
    .update({ active: false })
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId);

  if (updateError) {
    console.error("[deactivate-schedule] update failed", {
      clubId: auth.clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to deactivate the schedule." };
  }

  revalidateSchedulePaths(parsedId.data);
  return { ok: true, message: "Schedule deactivated." };
}

export async function reactivateScheduleAction(
  scheduleId: string,
  _previousState: ScheduleActionResult = { ok: false, message: "" }
): Promise<ScheduleActionResult> {
  const parsedId = scheduleIdSchema.safeParse(scheduleId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid schedule." };
  }

  const auth = await requireSchedulesManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { data: existing, error: existingError } = await auth.supabase
    .from("schedule")
    .select("id, active, group_id, location_id, weekday, start_time, end_time")
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[reactivate-schedule] lookup failed", {
      clubId: auth.clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the schedule." };
  }

  if (!existing) {
    return { ok: false, message: "Schedule not found." };
  }

  if (existing.active) {
    return { ok: true, message: "Schedule is already active." };
  }

  const duplicateCheck = await findExactActiveDuplicate(auth.supabase, {
    clubId: auth.clubId,
    groupId: existing.group_id,
    locationId: existing.location_id,
    weekday: existing.weekday,
    startTime: existing.start_time,
    endTime: existing.end_time,
    excludeScheduleId: parsedId.data,
  });
  if (duplicateCheck.ok === false) {
    return duplicateCheck;
  }

  const { error: updateError } = await auth.supabase
    .from("schedule")
    .update({ active: true })
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId);

  if (updateError) {
    if (isUniqueViolation(updateError)) {
      return {
        ok: false,
        message:
          "An active schedule with the same group, location, day and time already exists.",
      };
    }

    console.error("[reactivate-schedule] update failed", {
      clubId: auth.clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to reactivate the schedule." };
  }

  revalidateSchedulePaths(parsedId.data);
  return { ok: true, message: "Schedule reactivated." };
}
