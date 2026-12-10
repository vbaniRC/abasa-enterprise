"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import type { LocationActionResult } from "@/app/dashboard/locations/_lib/types";

const locationIdSchema = z.string().uuid("Invalid location.");

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || null);

const recommendedMaxAthletesSchema = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (!value) {
      return null;
    }

    if (!/^\d+$/.test(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Recommended max athletes must be a whole number.",
      });
      return z.NEVER;
    }

    const parsed = Number(value);

    if (!Number.isInteger(parsed) || parsed <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Recommended max athletes must be a positive whole number.",
      });
      return z.NEVER;
    }

    return parsed;
  });

const locationFieldsSchema = z.object({
  name: z.string().trim().min(1, "Location name is required."),
  address: optionalText,
  city: optionalText,
  description: optionalText,
  recommended_max_athletes: recommendedMaxAthletesSchema,
});

function getString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseLocationFields(formData: FormData) {
  return locationFieldsSchema.safeParse({
    name: getString(formData, "name"),
    address: getString(formData, "address"),
    city: getString(formData, "city"),
    description: getString(formData, "description"),
    recommended_max_athletes: getString(formData, "recommended_max_athletes"),
  });
}

function revalidateLocationPaths(locationId?: string) {
  revalidatePath("/dashboard/locations");

  if (locationId) {
    revalidatePath(`/dashboard/locations/${locationId}`);
    revalidatePath(`/dashboard/locations/${locationId}/edit`);
  }
}

async function requireLocationsManager(): Promise<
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
    console.error("[locations] profile permission lookup failed", {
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
      message: "You do not have permission to manage locations.",
    };
  }

  return { ok: true, supabase, clubId };
}

export async function createLocationAction(
  _previousState: LocationActionResult,
  formData: FormData
): Promise<LocationActionResult> {
  const parsed = parseLocationFields(formData);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form fields.",
    };
  }

  const auth = await requireLocationsManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { error } = await auth.supabase.from("locations").insert({
    club_id: auth.clubId,
    name: parsed.data.name,
    address: parsed.data.address,
    city: parsed.data.city,
    description: parsed.data.description,
    recommended_max_athletes: parsed.data.recommended_max_athletes,
    active: true,
  });

  if (error) {
    console.error("[create-location] insert failed", {
      clubId: auth.clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to create the location." };
  }

  revalidateLocationPaths();
  redirect("/dashboard/locations");
}

export async function updateLocationAction(
  locationId: string,
  _previousState: LocationActionResult,
  formData: FormData
): Promise<LocationActionResult> {
  const parsedId = locationIdSchema.safeParse(locationId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid location." };
  }

  const parsed = parseLocationFields(formData);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form fields.",
    };
  }

  const auth = await requireLocationsManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { data: existing, error: existingError } = await auth.supabase
    .from("locations")
    .select("id")
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[update-location] lookup failed", {
      clubId: auth.clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the location." };
  }

  if (!existing) {
    return { ok: false, message: "Location not found." };
  }

  const { error: updateError } = await auth.supabase
    .from("locations")
    .update({
      name: parsed.data.name,
      address: parsed.data.address,
      city: parsed.data.city,
      description: parsed.data.description,
      recommended_max_athletes: parsed.data.recommended_max_athletes,
    })
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId);

  if (updateError) {
    console.error("[update-location] update failed", {
      clubId: auth.clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to update the location." };
  }

  revalidateLocationPaths(parsedId.data);
  return { ok: true, message: "Location updated." };
}

export async function deactivateLocationAction(
  locationId: string,
  _previousState: LocationActionResult = { ok: false, message: "" }
): Promise<LocationActionResult> {
  const parsedId = locationIdSchema.safeParse(locationId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid location." };
  }

  const auth = await requireLocationsManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { data: existing, error: existingError } = await auth.supabase
    .from("locations")
    .select("id, active")
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[deactivate-location] lookup failed", {
      clubId: auth.clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the location." };
  }

  if (!existing) {
    return { ok: false, message: "Location not found." };
  }

  if (!existing.active) {
    return { ok: true, message: "Location is already inactive." };
  }

  const { error: updateError } = await auth.supabase
    .from("locations")
    .update({ active: false })
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId);

  if (updateError) {
    console.error("[deactivate-location] update failed", {
      clubId: auth.clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to deactivate the location." };
  }

  revalidateLocationPaths(parsedId.data);
  return { ok: true, message: "Location deactivated." };
}

export async function reactivateLocationAction(
  locationId: string,
  _previousState: LocationActionResult = { ok: false, message: "" }
): Promise<LocationActionResult> {
  const parsedId = locationIdSchema.safeParse(locationId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid location." };
  }

  const auth = await requireLocationsManager();

  if (auth.ok === false) {
    return { ok: false, message: auth.message };
  }

  const { data: existing, error: existingError } = await auth.supabase
    .from("locations")
    .select("id, active")
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[reactivate-location] lookup failed", {
      clubId: auth.clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify the location." };
  }

  if (!existing) {
    return { ok: false, message: "Location not found." };
  }

  if (existing.active) {
    return { ok: true, message: "Location is already active." };
  }

  const { error: updateError } = await auth.supabase
    .from("locations")
    .update({ active: true })
    .eq("id", parsedId.data)
    .eq("club_id", auth.clubId);

  if (updateError) {
    console.error("[reactivate-location] update failed", {
      clubId: auth.clubId,
      code: updateError.code,
    });
    return { ok: false, message: "Unable to reactivate the location." };
  }

  revalidateLocationPaths(parsedId.data);
  return { ok: true, message: "Location reactivated." };
}
