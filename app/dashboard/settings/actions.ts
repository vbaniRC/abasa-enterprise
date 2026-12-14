"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  isEmailShapedDisplayName,
  normalizeDisplayName,
} from "@/app/dashboard/_lib/dashboard-welcome";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";

const displayNameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters.")
  .max(120, "Name must be under 120 characters.")
  .refine((value) => !isEmailShapedDisplayName(value), {
    message: "Enter your real name, not an email address.",
  })
  .transform((value) => normalizeDisplayName(value))
  .refine((value): value is string => Boolean(value), {
    message: "Enter a valid display name.",
  });

function statePath(type: "success" | "error", message: string) {
  return `/dashboard/settings?${new URLSearchParams({ [type]: message }).toString()}`;
}

/**
 * Update only the authenticated manager's own profiles.full_name.
 * Requires club-manager access (matches settings ManagerOnlyGate).
 * Does not touch other profiles or link to member records.
 */
export async function updateOwnDisplayNameAction(formData: FormData) {
  const access = await requireClubManager();

  const parsed = displayNameSchema.safeParse(formData.get("full_name"));

  if (!parsed.success) {
    redirect(
      statePath(
        "error",
        parsed.error.issues[0]?.message ?? "Check the name field."
      )
    );
  }

  if (!access.profile || access.profile.id !== access.user.id) {
    redirect(statePath("error", "Your profile could not be loaded."));
  }

  const supabase = getMembersAdminClient();
  const userId = access.user.id;

  const { error: profileError } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data })
    .eq("id", userId);

  if (profileError) {
    redirect(statePath("error", profileError.message));
  }

  // Keep Auth metadata aligned so other UI that reads user_metadata stays consistent.
  const { error: authError } = await supabase.auth.admin.updateUserById(
    userId,
    {
      user_metadata: {
        ...(access.user.user_metadata ?? {}),
        full_name: parsed.data,
      },
    }
  );

  if (authError) {
    redirect(
      statePath(
        "error",
        "Name saved to profile, but Auth metadata could not be updated."
      )
    );
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/settings");
  redirect(statePath("success", "Display name updated."));
}
