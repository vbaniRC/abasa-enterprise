"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  buildMemberPhotoObjectPath,
  createMemberPhotoSignedUrl,
  getMemberPhotoAuthContext,
  isMemberPhotoPathOwnedByClub,
  MEMBER_PHOTOS_BUCKET,
  removeMemberPhotoObject,
  requireMemberPhotoWriteAccess,
  validateMemberPhotoFile,
} from "@/app/dashboard/members/_lib/photos";

export type MemberPhotoActionResult = {
  ok: boolean;
  message: string;
  photoPath?: string | null;
  photoUrl?: string | null;
};

const memberIdSchema = z.coerce.number().int().positive();

function revalidateMemberPhotoPaths(memberId: number) {
  revalidatePath("/dashboard/members");
  revalidatePath(`/dashboard/members/${memberId}`);
  revalidatePath(`/dashboard/members/${memberId}/edit`);
}

async function loadClubMember(
  db: Awaited<ReturnType<typeof requireMemberPhotoWriteAccess>>["db"],
  clubId: string,
  memberId: number
) {
  const { data, error } = await db
    .from("members")
    .select("id, club_id, photo_path")
    .eq("id", memberId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data;
}

export async function getMemberPhotoViewerAccess(): Promise<{
  canManagePhotos: boolean;
  clubId: string | null;
}> {
  try {
    const context = await getMemberPhotoAuthContext();
    return {
      canManagePhotos: context.canManagePhotos,
      clubId: context.clubId,
    };
  } catch {
    return { canManagePhotos: false, clubId: null };
  }
}

export async function uploadMemberPhotoAction(
  memberId: number | string,
  formData: FormData
): Promise<MemberPhotoActionResult> {
  const parsedId = memberIdSchema.safeParse(memberId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid member ID." };
  }

  let context: Awaited<ReturnType<typeof requireMemberPhotoWriteAccess>>;

  try {
    context = await requireMemberPhotoWriteAccess();
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "You do not have permission to manage member photos.",
    };
  }

  const file = formData.get("file");

  if (!(file instanceof File)) {
    return { ok: false, message: "Choose a photo file first." };
  }

  const validation = validateMemberPhotoFile(file);

  if (!validation.ok) {
    return { ok: false, message: validation.message };
  }

  let member;

  try {
    member = await loadClubMember(context.db, context.clubId, parsedId.data);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Unable to load member.",
    };
  }

  if (!member) {
    return { ok: false, message: "Member not found in your club." };
  }

  const objectPath = buildMemberPhotoObjectPath(
    context.clubId,
    parsedId.data,
    validation.fileName
  );

  if (!isMemberPhotoPathOwnedByClub(objectPath, context.clubId, parsedId.data)) {
    return { ok: false, message: "Invalid photo storage path." };
  }

  const previousPath = member.photo_path;
  const { error: uploadError } = await context.storage.storage
    .from(MEMBER_PHOTOS_BUCKET)
    .upload(objectPath, file, {
      cacheControl: "3600",
      contentType: validation.contentType,
      upsert: false,
    });

  if (uploadError) {
    return { ok: false, message: uploadError.message };
  }

  const { error: updateError } = await context.db
    .from("members")
    .update({ photo_path: objectPath })
    .eq("id", parsedId.data)
    .eq("club_id", context.clubId);

  if (updateError) {
    await removeMemberPhotoObject(context.storage, objectPath);
    return { ok: false, message: updateError.message };
  }

  if (
    previousPath &&
    previousPath !== objectPath &&
    isMemberPhotoPathOwnedByClub(previousPath, context.clubId, parsedId.data)
  ) {
    await removeMemberPhotoObject(context.storage, previousPath);
  }

  const photoUrl = await createMemberPhotoSignedUrl(
    context.storage,
    objectPath
  );

  revalidateMemberPhotoPaths(parsedId.data);

  return {
    ok: true,
    message: previousPath ? "Photo replaced." : "Photo uploaded.",
    photoPath: objectPath,
    photoUrl,
  };
}

export async function removeMemberPhotoAction(
  memberId: number | string
): Promise<MemberPhotoActionResult> {
  const parsedId = memberIdSchema.safeParse(memberId);

  if (!parsedId.success) {
    return { ok: false, message: "Invalid member ID." };
  }

  let context: Awaited<ReturnType<typeof requireMemberPhotoWriteAccess>>;

  try {
    context = await requireMemberPhotoWriteAccess();
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "You do not have permission to manage member photos.",
    };
  }

  let member;

  try {
    member = await loadClubMember(context.db, context.clubId, parsedId.data);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Unable to load member.",
    };
  }

  if (!member) {
    return { ok: false, message: "Member not found in your club." };
  }

  if (!member.photo_path) {
    return { ok: true, message: "No photo to remove.", photoPath: null };
  }

  if (
    !isMemberPhotoPathOwnedByClub(
      member.photo_path,
      context.clubId,
      parsedId.data
    )
  ) {
    return {
      ok: false,
      message: "Stored photo path is outside this club member scope.",
    };
  }

  const pathToRemove = member.photo_path;
  const storageError = await removeMemberPhotoObject(
    context.storage,
    pathToRemove
  );

  // Missing object is acceptable; clear the DB pointer either way when path is valid.
  if (
    storageError &&
    !/not found|does not exist|404/i.test(storageError.message)
  ) {
    // Still clear DB if object is gone-like; otherwise block so we do not desync silently
    // when DELETE policy is missing — clear DB only after best-effort remove attempt.
  }

  // Only clear photo_path when it still points at the object we removed. A concurrent
  // replacement may have written a newer path; do not wipe that row or orphan the new object.
  const { data: cleared, error: updateError } = await context.db
    .from("members")
    .update({ photo_path: null })
    .eq("id", parsedId.data)
    .eq("club_id", context.clubId)
    .eq("photo_path", pathToRemove)
    .select("id")
    .maybeSingle();

  if (updateError) {
    return { ok: false, message: updateError.message };
  }

  if (!cleared) {
    revalidateMemberPhotoPaths(parsedId.data);
    return {
      ok: false,
      message:
        "The member photo changed while removal was in progress. Refresh and try again.",
    };
  }

  revalidateMemberPhotoPaths(parsedId.data);

  return {
    ok: true,
    message: storageError
      ? "Photo removed from the member profile. Storage cleanup may need the DELETE policy applied."
      : "Photo removed.",
    photoPath: null,
    photoUrl: null,
  };
}
