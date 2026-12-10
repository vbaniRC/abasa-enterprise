"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import type { GroupActionResult } from "@/app/dashboard/groups/_lib/types";
import type { CreateGroupActionResult } from "@/app/dashboard/programs/_lib/types";

const groupIdSchema = z.string().uuid("Invalid group.");

const groupFieldsSchema = z.object({
  program_id: z.string().uuid("Select a valid program."),
  name: z.string().trim().min(1, "Group name is required."),
  level: z.string().trim().optional().transform((value) => value || null),
  age_group: z.string().trim().optional().transform((value) => value || null),
  description: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || null),
  min_age: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? Number(value) : null))
    .refine((value) => value === null || Number.isFinite(value), {
      message: "Min age must be a number.",
    }),
  max_age: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? Number(value) : null))
    .refine((value) => value === null || Number.isFinite(value), {
      message: "Max age must be a number.",
    }),
});

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseGroupFields(formData: FormData) {
  return groupFieldsSchema.safeParse({
    program_id: getString(formData, "program_id"),
    name: getString(formData, "name"),
    level: getString(formData, "level"),
    age_group: getString(formData, "age_group"),
    description: getString(formData, "description"),
    min_age: getString(formData, "min_age"),
    max_age: getString(formData, "max_age"),
  });
}

async function assertProgramInClub(
  supabase: Awaited<ReturnType<typeof requireUserClubId>>["supabase"],
  clubId: string,
  programId: string
): Promise<GroupActionResult | null> {
  const { data: program, error: programError } = await supabase
    .from("programs")
    .select("id")
    .eq("id", programId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (programError) {
    console.error("[groups] program validation failed", {
      clubId,
      code: programError.code,
    });
    return { ok: false, message: "Unable to validate the selected program." };
  }

  if (!program) {
    return {
      ok: false,
      message: "Selected program is not available for this club.",
    };
  }

  return null;
}

function revalidateGroupPaths(groupId?: string) {
  revalidatePath("/dashboard/groups");
  revalidatePath("/dashboard/programs");
  revalidatePath("/dashboard/members");

  if (groupId) {
    revalidatePath(`/dashboard/groups/${groupId}`);
    revalidatePath(`/dashboard/groups/${groupId}/edit`);
  }
}

async function requireGroupsManager(): Promise<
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
    console.error("[groups] profile permission lookup failed", {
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
      message: "You do not have permission to manage groups.",
    };
  }

  return { ok: true, supabase, clubId };
}

export async function createGroupAction(
  _previousState: CreateGroupActionResult,
  formData: FormData
): Promise<CreateGroupActionResult> {
  const parsed = parseGroupFields(formData);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form fields.",
    };
  }

  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const programCheck = await assertProgramInClub(
    supabase,
    clubId,
    parsed.data.program_id
  );

  if (programCheck) {
    return programCheck;
  }

  const { error: insertError } = await supabase.from("groups").insert({
    club_id: clubId,
    program_id: parsed.data.program_id,
    name: parsed.data.name,
    level: parsed.data.level,
    age_group: parsed.data.age_group,
    description: parsed.data.description,
    min_age: parsed.data.min_age,
    max_age: parsed.data.max_age,
  });

  if (insertError) {
    console.error("[create-group] insert failed", {
      clubId,
      code: insertError.code,
    });
    return { ok: false, message: "Unable to create the group." };
  }

  revalidateGroupPaths();
  redirect("/dashboard/groups");
}

export async function updateGroupAction(
  groupId: string,
  _previousState: GroupActionResult,
  formData: FormData
): Promise<GroupActionResult> {
  const parsedId = groupIdSchema.safeParse(groupId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid group." };
  }

  const parsed = parseGroupFields(formData);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form fields.",
    };
  }

  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const { data: existing, error: existingError } = await supabase
    .from("groups")
    .select("id")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[update-group] group lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the group." };
  }

  if (!existing) {
    return { ok: false, message: "Group not found." };
  }

  const programCheck = await assertProgramInClub(
    supabase,
    clubId,
    parsed.data.program_id
  );

  if (programCheck) {
    return programCheck;
  }

  const { error: updateError } = await supabase
    .from("groups")
    .update({
      program_id: parsed.data.program_id,
      name: parsed.data.name,
      level: parsed.data.level,
      age_group: parsed.data.age_group,
      description: parsed.data.description,
      min_age: parsed.data.min_age,
      max_age: parsed.data.max_age,
    })
    .eq("id", parsedId.data)
    .eq("club_id", clubId);

  if (updateError) {
    console.error("[update-group] update failed", {
      clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to update the group." };
  }

  revalidateGroupPaths(parsedId.data);
  redirect(`/dashboard/groups/${parsedId.data}`);
}

export async function deleteGroupAction(
  groupId: string,
  _previousState: GroupActionResult
): Promise<GroupActionResult> {
  const parsedId = groupIdSchema.safeParse(groupId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid group." };
  }

  const auth = await requireGroupsManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { supabase, clubId } = auth;

  const { data: existing, error: existingError } = await supabase
    .from("groups")
    .select("id")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[delete-group] group lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the group." };
  }

  if (!existing) {
    return { ok: false, message: "Group not found." };
  }

  // Authoritative dependency check: do not delete memberships first, and do not
  // rely only on catching a raw FK violation after a partial delete attempt.
  const { count: scheduleCount, error: scheduleDependencyError } = await supabase
    .from("schedule")
    .select("id", { count: "exact", head: true })
    .eq("club_id", clubId)
    .eq("group_id", parsedId.data);

  if (scheduleDependencyError) {
    console.error("[delete-group] schedule dependency check failed", {
      clubId,
      code: scheduleDependencyError.code,
    });
    return {
      ok: false,
      message: "Unable to verify whether this group is used by schedules.",
    };
  }

  if ((scheduleCount ?? 0) > 0) {
    return {
      ok: false,
      message:
        "This group cannot be deleted because it is used by one or more schedules. Deactivate or update the related schedules first.",
    };
  }

  const {
    count: sessionCount,
    error: sessionDependencyError,
  } = await supabase
    .from("training_sessions")
    .select("id", { count: "exact", head: true })
    .eq("club_id", clubId)
    .eq("group_id", parsedId.data);

  if (sessionDependencyError) {
    console.error("[delete-group] training session dependency check failed", {
      clubId,
      code: sessionDependencyError.code,
    });
    return {
      ok: false,
      message:
        "Unable to verify whether this group is used by training sessions.",
    };
  }

  if ((sessionCount ?? 0) > 0) {
    return {
      ok: false,
      message:
        "This group cannot be deleted because it is used by one or more training sessions.",
    };
  }

  const { error: deleteError } = await supabase
    .from("groups")
    .delete()
    .eq("id", parsedId.data)
    .eq("club_id", clubId);

  if (deleteError) {
    console.error("[delete-group] delete failed", {
      clubId,
      code: deleteError.code,
    });
    return { ok: false, message: "Unable to delete the group." };
  }

  revalidateGroupPaths(parsedId.data);
  redirect("/dashboard/groups");
}
