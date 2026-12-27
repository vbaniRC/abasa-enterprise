"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  clubCoreUpdateSchema,
  clubInformationUpdateSchema,
  clubInformationFromUpdateRow,
  coreUpdateToRow,
  informationUpdateToRow,
  toClubInformationData,
  type ClubInformationData,
} from "@/app/dashboard/club/_lib/club-update";
import {
  findAuthUserByEmail,
  getClubContext,
} from "@/app/dashboard/club/_lib/data";

const coachEmailSchema = z
  .string()
  .trim()
  .email("Enter a valid coach email address.");

const profileIdSchema = z.string().trim().min(1, "Missing coach profile ID.");

const logoUrlSchema = z
  .string()
  .trim()
  .url("Logo URL must be a valid public URL.")
  .max(2048, "Logo URL is too long.");

function statePath(
  path: string,
  type: "success" | "error",
  message: string
) {
  return `${path}?${new URLSearchParams({ [type]: message }).toString()}`;
}

function canManageClubProfile(profile: {
  is_owner?: boolean | null;
  role?: string | null;
} | null) {
  return Boolean(
    profile?.is_owner ||
      ["owner", "admin", "superadmin"].includes(profile?.role ?? "")
  );
}

async function requireClub(path: string) {
  const context = await getClubContext();

  if (!context.club) {
    redirect(statePath(path, "error", "Club not found."));
  }

  if (!canManageClubProfile(context.profile)) {
    redirect(statePath(path, "error", "You do not have permission to manage this club."));
  }

  return {
    ...context,
    club: context.club,
  };
}

export type ClubInformationUpdateResult =
  | { ok: true; message: string; club: ClubInformationData }
  | { ok: false; message: string };

/**
 * Non-redirecting update for Club Information modal edit mode.
 * Authorisation uses the authenticated profile's club_id from getClubContext —
 * never a client-supplied club id.
 */
export async function updateClubInformationAction(
  input: Record<string, unknown>
): Promise<ClubInformationUpdateResult> {
  const parsed = clubInformationUpdateSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form fields.",
    };
  }

  const context = await getClubContext();

  if (!context.club) {
    return { ok: false, message: "Club not found." };
  }

  if (!canManageClubProfile(context.profile)) {
    return {
      ok: false,
      message: "You do not have permission to manage this club.",
    };
  }

  const row = informationUpdateToRow(parsed.data);
  const { error } = await context.supabase
    .from("club")
    .update(row)
    .eq("id", context.club.id);

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/dashboard/club");
  revalidatePath("/dashboard/club/edit");
  revalidatePath("/dashboard");

  const { data: refreshed } = await context.supabase
    .from("club")
    .select("*")
    .eq("id", context.club.id)
    .maybeSingle();

  const club = refreshed
    ? toClubInformationData(refreshed)
    : clubInformationFromUpdateRow(row, {
        logo_url: context.club.logo_url,
        created_at: context.club.created_at,
      });

  return {
    ok: true,
    message: "Club information updated.",
    club,
  };
}

export async function updateClubAction(formData: FormData) {
  const parsed = clubCoreUpdateSchema.safeParse(Object.fromEntries(formData));

  if (!parsed.success) {
    redirect(
      statePath(
        "/dashboard/club/edit",
        "error",
        parsed.error.issues[0]?.message ?? "Check the form fields."
      )
    );
  }

  const { supabase, club } = await requireClub("/dashboard/club/edit");
  const { error } = await supabase
    .from("club")
    .update(coreUpdateToRow(parsed.data))
    .eq("id", club.id);

  if (error) {
    redirect(statePath("/dashboard/club/edit", "error", error.message));
  }

  revalidatePath("/dashboard/club");
  revalidatePath("/dashboard/club/edit");
  redirect(statePath("/dashboard/club/edit", "success", "Club updated."));
}

export async function addCoachAction(formData: FormData) {
  const parsed = coachEmailSchema.safeParse(formData.get("email"));

  if (!parsed.success) {
    redirect(
      statePath(
        "/dashboard/club/roles",
        "error",
        parsed.error.issues[0]?.message ?? "Enter a valid coach email."
      )
    );
  }

  const { supabase, club } = await requireClub("/dashboard/club/roles");
  const coachUser = await findAuthUserByEmail(supabase, parsed.data);

  if (!coachUser) {
    redirect(
      statePath(
        "/dashboard/club/roles",
        "error",
        "No user profile exists for that email."
      )
    );
  }

  const fullName =
    typeof coachUser.user_metadata?.full_name === "string"
      ? coachUser.user_metadata.full_name
      : coachUser.email ?? "Coach";

  const { data: existingProfile } = await supabase
    .from("profiles")
    .select("id, role, is_owner, club_id")
    .eq("id", coachUser.id)
    .maybeSingle();

  if (existingProfile?.club_id && existingProfile.club_id !== club.id) {
    redirect(
      statePath(
        "/dashboard/club/roles",
        "error",
        "That login belongs to another club."
      )
    );
  }

  const preserveManagerRole = Boolean(
    existingProfile?.is_owner ||
      ["owner", "admin", "superadmin"].includes(existingProfile?.role ?? "")
  );

  const upsertRow = {
    id: coachUser.id,
    full_name: fullName,
    role: preserveManagerRole ? existingProfile?.role ?? "admin" : "coach",
    club_id: club.id,
    coach_access: true,
  };

  let { error } = await supabase.from("profiles").upsert(upsertRow, {
    onConflict: "id",
  });

  if (error && /coach_access/i.test(error.message) && !preserveManagerRole) {
    const retry = await supabase.from("profiles").upsert(
      {
        id: coachUser.id,
        full_name: fullName,
        role: "coach",
        club_id: club.id,
      },
      { onConflict: "id" }
    );
    error = retry.error;
  }

  if (error) {
    redirect(statePath("/dashboard/club/roles", "error", error.message));
  }

  revalidatePath("/dashboard/club/roles");
  redirect(statePath("/dashboard/club/roles", "success", "Coach added."));
}

export async function removeCoachAction(formData: FormData) {
  const parsed = profileIdSchema.safeParse(formData.get("profileId"));

  if (!parsed.success) {
    redirect(statePath("/dashboard/club/roles", "error", "Coach not found."));
  }

  const { supabase, club } = await requireClub("/dashboard/club/roles");

  if (parsed.data === club.owner_id) {
    redirect(
      statePath("/dashboard/club/roles", "error", "Owner role is read-only.")
    );
  }

  const withAccess = await supabase
    .from("profiles")
    .select("id, role, is_owner, club_id, coach_access")
    .eq("id", parsed.data)
    .eq("club_id", club.id)
    .maybeSingle();

  const fallback =
    withAccess.error && /coach_access/i.test(withAccess.error.message)
      ? await supabase
          .from("profiles")
          .select("id, role, is_owner, club_id")
          .eq("id", parsed.data)
          .eq("club_id", club.id)
          .maybeSingle()
      : withAccess;

  const target = fallback.data as
    | {
        id: string;
        role: string | null;
        is_owner: boolean | null;
        club_id: string | null;
        coach_access?: boolean | null;
      }
    | null;

  if (!target || target.club_id !== club.id) {
    redirect(statePath("/dashboard/club/roles", "error", "Coach not found."));
  }

  const hasCoachAccess =
    target.role === "coach" || Boolean(target.coach_access);
  if (!hasCoachAccess) {
    redirect(
      statePath(
        "/dashboard/club/roles",
        "error",
        "That login does not have coach access."
      )
    );
  }

  const preserveManagerRole = Boolean(
    target.is_owner ||
      ["owner", "admin", "superadmin"].includes(target.role ?? "")
  );

  let { error } = await supabase
    .from("profiles")
    .update(
      preserveManagerRole
        ? { coach_access: false }
        : { coach_access: false, role: "member" }
    )
    .eq("id", parsed.data)
    .eq("club_id", club.id)
    .or("role.eq.coach,coach_access.eq.true");

  if (error && /coach_access/i.test(error.message) && !preserveManagerRole) {
    const retry = await supabase
      .from("profiles")
      .update({ role: "member" })
      .eq("id", parsed.data)
      .eq("club_id", club.id)
      .eq("role", "coach");
    error = retry.error;
  }

  if (error) {
    redirect(statePath("/dashboard/club/roles", "error", error.message));
  }

  revalidatePath("/dashboard/club/roles");
  redirect(statePath("/dashboard/club/roles", "success", "Coach removed."));
}

export async function updateClubLogoAction(logoUrl: string) {
  const parsed = logoUrlSchema.safeParse(logoUrl);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid logo URL.",
    };
  }

  const { supabase, club } = await requireClub("/dashboard/club/logo");
  const { error } = await supabase
    .from("club")
    .update({ logo_url: parsed.data })
    .eq("id", club.id);

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath("/dashboard/club");
  revalidatePath("/dashboard/club/logo");

  return { ok: true, message: "Logo updated." };
}
