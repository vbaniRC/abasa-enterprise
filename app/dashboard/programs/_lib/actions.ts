"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import type { ProgramActionResult } from "@/app/dashboard/programs/_lib/types";

const programIdSchema = z.string().uuid("Invalid program.");

const programFieldsSchema = z.object({
  name: z.string().trim().min(1, "Program name is required."),
  description: z
    .string()
    .trim()
    .optional()
    .transform((value) => value || null),
});

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseProgramFields(formData: FormData) {
  return programFieldsSchema.safeParse({
    name: getString(formData, "name"),
    description: getString(formData, "description"),
  });
}

function revalidateProgramPaths(programId?: string) {
  revalidatePath("/dashboard/programs");
  revalidatePath("/dashboard/groups");
  revalidatePath("/dashboard/groups/add");
  revalidatePath("/dashboard/members");

  if (programId) {
    revalidatePath(`/dashboard/programs/${programId}`);
  }
}

export async function createProgramAction(
  _previousState: ProgramActionResult,
  formData: FormData
): Promise<ProgramActionResult> {
  const parsed = parseProgramFields(formData);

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

  const { error: insertError } = await supabase.from("programs").insert({
    club_id: clubId,
    name: parsed.data.name,
    description: parsed.data.description,
  });

  if (insertError) {
    console.error("[create-program] insert failed", {
      clubId,
      code: insertError.code,
    });
    return { ok: false, message: "Unable to create the program." };
  }

  revalidateProgramPaths();
  redirect("/dashboard/programs");
}

export async function updateProgramAction(
  programId: string,
  _previousState: ProgramActionResult,
  formData: FormData
): Promise<ProgramActionResult> {
  const parsedId = programIdSchema.safeParse(programId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid program." };
  }

  const parsed = parseProgramFields(formData);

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
    .from("programs")
    .select("id")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[update-program] program lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the program." };
  }

  if (!existing) {
    return { ok: false, message: "Program not found." };
  }

  const { error: updateError } = await supabase
    .from("programs")
    .update({
      name: parsed.data.name,
      description: parsed.data.description,
    })
    .eq("id", parsedId.data)
    .eq("club_id", clubId);

  if (updateError) {
    console.error("[update-program] update failed", {
      clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to update the program." };
  }

  revalidateProgramPaths(parsedId.data);
  redirect("/dashboard/programs");
}

const PROGRAM_HAS_GROUPS_MESSAGE =
  "This program cannot be deleted because it still contains groups. Reassign or remove those groups first.";

function isDependencyDeleteError(error: {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}) {
  if (error.code === "23503") {
    return true;
  }

  const haystack = `${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`.toLowerCase();
  return (
    haystack.includes("foreign key") ||
    haystack.includes("violates foreign key") ||
    haystack.includes("groups_program_id_fkey")
  );
}

export async function deleteProgramAction(
  programId: string,
  _previousState: ProgramActionResult
): Promise<ProgramActionResult> {
  const parsedId = programIdSchema.safeParse(programId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid program." };
  }

  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const { data: existing, error: existingError } = await supabase
    .from("programs")
    .select("id")
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[delete-program] program lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the program." };
  }

  if (!existing) {
    return { ok: false, message: "Program not found." };
  }

  const { count: groupCount, error: groupCountError } = await supabase
    .from("groups")
    .select("id", { count: "exact", head: true })
    .eq("program_id", parsedId.data)
    .eq("club_id", clubId);

  if (groupCountError) {
    console.error("[delete-program] group dependency check failed", {
      clubId,
      code: groupCountError.code,
    });
    return { ok: false, message: "Unable to verify program groups." };
  }

  if ((groupCount ?? 0) > 0) {
    return { ok: false, message: PROGRAM_HAS_GROUPS_MESSAGE };
  }

  // Re-check immediately before delete to shrink the race window.
  const { count: finalGroupCount, error: finalGroupCountError } = await supabase
    .from("groups")
    .select("id", { count: "exact", head: true })
    .eq("program_id", parsedId.data)
    .eq("club_id", clubId);

  if (finalGroupCountError) {
    console.error("[delete-program] final group dependency check failed", {
      clubId,
      code: finalGroupCountError.code,
    });
    return { ok: false, message: "Unable to verify program groups." };
  }

  if ((finalGroupCount ?? 0) > 0) {
    return { ok: false, message: PROGRAM_HAS_GROUPS_MESSAGE };
  }

  const { error: deleteError } = await supabase
    .from("programs")
    .delete()
    .eq("id", parsedId.data)
    .eq("club_id", clubId);

  if (deleteError) {
    console.error("[delete-program] delete failed", {
      clubId,
      code: deleteError.code,
    });

    if (isDependencyDeleteError(deleteError)) {
      return { ok: false, message: PROGRAM_HAS_GROUPS_MESSAGE };
    }

    return { ok: false, message: "Unable to delete the program." };
  }

  revalidateProgramPaths(parsedId.data);
  redirect("/dashboard/programs");
}
