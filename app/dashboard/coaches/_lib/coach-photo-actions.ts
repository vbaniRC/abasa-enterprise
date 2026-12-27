"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  createMemberPhotoSignedUrl,
  getMemberPhotoAuthContext,
  removeMemberPhotoObject,
} from "@/app/dashboard/members/_lib/photos";
import { isFailure, parseCoachId } from "@/app/dashboard/coaches/_lib/coach-input";
import {
  coachMutationMessage,
  decideCoachMutation,
  readCoachManagementWritesEnabled,
} from "@/app/dashboard/coaches/_lib/coach-management-gate";
import { probeCoachSchemaLive } from "@/app/dashboard/coaches/_lib/coach-schema";
import {
  buildCoachPhotoObjectPath,
  COACH_PHOTOS_BUCKET,
  isCoachPhotoPathOwnedByClub,
  validateCoachPhotoFile,
} from "@/app/dashboard/coaches/_lib/coach-photos";
import { resolveCoachPhotoSource } from "@/app/dashboard/coaches/_lib/coach-identity";

export type CoachPhotoActionResult = {
  ok: boolean;
  message: string;
  photoPath?: string | null;
  photoUrl?: string | null;
  photoSource?: "coach" | "member" | "none";
};

async function rejectClosedPhotoWrites(): Promise<CoachPhotoActionResult | null> {
  const access = await requireClubManager();
  const schema = await probeCoachSchemaLive();
  const decision = decideCoachMutation({
    authenticated: true,
    authorised: access.canManageClub,
    clubId: access.clubId,
    writesEnabled: readCoachManagementWritesEnabled(),
    columnsReady: schema.columnsReady,
    rlsVerified: schema.rlsVerified,
  });

  if (isFailure(decision)) {
    return { ok: false, message: coachMutationMessage(decision.block) };
  }

  if (!schema.identityReady) {
    return {
      ok: false,
      message: "Coach photo management is being prepared and is not yet available.",
    };
  }

  return null;
}

async function loadClubCoachPhoto(clubId: string, coachId: string) {
  const context = await getMemberPhotoAuthContext();
  const { data, error } = await context.db
    .from("coaches")
    .select("id, club_id, photo_path, member_id")
    .eq("id", coachId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data as
    | {
        id: string;
        club_id: string;
        photo_path: string | null;
        member_id: number | null;
      }
    | null;
}

export async function getCoachPhotoDisplay(coachIdInput: unknown): Promise<{
  photoUrl: string | null;
  photoSource: "coach" | "member" | "none";
  canManagePhotos: boolean;
}> {
  try {
    const access = await requireClubManager();
    const coachId = parseCoachId(coachIdInput);
    if (!access.clubId || !coachId) {
      return { photoUrl: null, photoSource: "none", canManagePhotos: false };
    }

    const schema = await probeCoachSchemaLive();
    const context = await getMemberPhotoAuthContext();
    const coachQuery = schema.identityReady
      ? context.db
          .from("coaches")
          .select("id, club_id, photo_path, member_id")
          .eq("id", coachId)
          .eq("club_id", access.clubId)
          .maybeSingle()
      : context.db
          .from("coaches")
          .select("id, club_id")
          .eq("id", coachId)
          .eq("club_id", access.clubId)
          .maybeSingle();
    const { data: coach } = await coachQuery;

    if (!coach) {
      return {
        photoUrl: null,
        photoSource: "none",
        canManagePhotos: context.canManagePhotos,
      };
    }

    let memberPhotoPath: string | null = null;
    const memberId =
      schema.identityReady && "member_id" in coach ? coach.member_id : null;
    if (typeof memberId === "number") {
      const { data: member } = await context.db
        .from("members")
        .select("photo_path, club_id")
        .eq("id", memberId)
        .eq("club_id", access.clubId)
        .maybeSingle();
      memberPhotoPath = member?.photo_path ?? null;
    }

    const resolved = resolveCoachPhotoSource({
      coachPhotoPath:
        schema.identityReady &&
        "photo_path" in coach &&
        typeof coach.photo_path === "string"
          ? coach.photo_path
          : null,
      memberPhotoPath,
    });
    const photoUrl = await createMemberPhotoSignedUrl(context.storage, resolved.path);

    return {
      photoUrl,
      photoSource: resolved.source,
      canManagePhotos: context.canManagePhotos && schema.identityReady,
    };
  } catch {
    return { photoUrl: null, photoSource: "none", canManagePhotos: false };
  }
}

export async function uploadCoachPhotoAction(
  coachIdInput: unknown,
  formData: FormData
): Promise<CoachPhotoActionResult> {
  const blocked = await rejectClosedPhotoWrites();
  if (blocked) {
    return blocked;
  }

  const coachId = parseCoachId(coachIdInput);
  if (!coachId) {
    return { ok: false, message: "Coach not found." };
  }

  let context;
  try {
    context = await getMemberPhotoAuthContext();
    if (!context.canManagePhotos) {
      return {
        ok: false,
        message: "You do not have permission to manage coach photos for this club.",
      };
    }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "You do not have permission to manage coach photos.",
    };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { ok: false, message: "Choose a photo file first." };
  }

  const validation = validateCoachPhotoFile(file);
  if (!validation.ok) {
    return { ok: false, message: validation.message };
  }

  let coach;
  try {
    coach = await loadClubCoachPhoto(context.clubId, coachId);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Unable to load coach.",
    };
  }

  if (!coach) {
    return { ok: false, message: "Coach not found in your club." };
  }

  const objectPath = buildCoachPhotoObjectPath(
    context.clubId,
    coachId,
    validation.fileName
  );

  if (!isCoachPhotoPathOwnedByClub(objectPath, context.clubId, coachId)) {
    return { ok: false, message: "Invalid photo storage path." };
  }

  const previousPath = coach.photo_path;
  const { error: uploadError } = await context.storage.storage
    .from(COACH_PHOTOS_BUCKET)
    .upload(objectPath, file, {
      cacheControl: "3600",
      contentType: validation.contentType,
      upsert: false,
    });

  if (uploadError) {
    return { ok: false, message: uploadError.message };
  }

  const { error: updateError } = await context.db
    .from("coaches")
    .update({ photo_path: objectPath })
    .eq("id", coachId)
    .eq("club_id", context.clubId);

  if (updateError) {
    await removeMemberPhotoObject(context.storage, objectPath);
    return { ok: false, message: updateError.message };
  }

  if (
    previousPath &&
    previousPath !== objectPath &&
    isCoachPhotoPathOwnedByClub(previousPath, context.clubId, coachId)
  ) {
    await removeMemberPhotoObject(context.storage, previousPath);
  }

  const photoUrl = await createMemberPhotoSignedUrl(context.storage, objectPath);
  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);

  return {
    ok: true,
    message: previousPath ? "Photo replaced." : "Photo uploaded.",
    photoPath: objectPath,
    photoUrl,
    photoSource: "coach",
  };
}

export async function removeCoachPhotoAction(
  coachIdInput: unknown
): Promise<CoachPhotoActionResult> {
  const blocked = await rejectClosedPhotoWrites();
  if (blocked) {
    return blocked;
  }

  const coachId = parseCoachId(coachIdInput);
  if (!coachId) {
    return { ok: false, message: "Coach not found." };
  }

  let context;
  try {
    context = await getMemberPhotoAuthContext();
    if (!context.canManagePhotos) {
      return {
        ok: false,
        message: "You do not have permission to manage coach photos for this club.",
      };
    }
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "You do not have permission to manage coach photos.",
    };
  }

  let coach;
  try {
    coach = await loadClubCoachPhoto(context.clubId, coachId);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Unable to load coach.",
    };
  }

  if (!coach) {
    return { ok: false, message: "Coach not found in your club." };
  }

  if (!coach.photo_path) {
    return {
      ok: true,
      message: coach.member_id
        ? "No coach-specific photo to remove. The linked member photo was left unchanged."
        : "No photo to remove.",
      photoPath: null,
      photoSource: coach.member_id ? "member" : "none",
    };
  }

  if (!isCoachPhotoPathOwnedByClub(coach.photo_path, context.clubId, coachId)) {
    return {
      ok: false,
      message: "Stored photo path is outside this club coach scope.",
    };
  }

  const pathToRemove = coach.photo_path;
  const storageError = await removeMemberPhotoObject(context.storage, pathToRemove);

  const { data: cleared, error: updateError } = await context.db
    .from("coaches")
    .update({ photo_path: null })
    .eq("id", coachId)
    .eq("club_id", context.clubId)
    .eq("photo_path", pathToRemove)
    .select("id")
    .maybeSingle();

  if (updateError) {
    return { ok: false, message: updateError.message };
  }

  if (!cleared) {
    return {
      ok: false,
      message:
        "The coach photo changed while removal was in progress. Refresh and try again.",
    };
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);

  return {
    ok: true,
    message: storageError
      ? "Coach photo removed. Storage cleanup may need the DELETE policy applied."
      : "Coach photo removed. Any linked member photo was left unchanged.",
    photoPath: null,
    photoUrl: null,
    photoSource: "none",
  };
}
