import "server-only";

import type { User } from "@supabase/supabase-js";

import { isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import {
  createMembersAuthClient,
  createMembersAdminClient,
  getMembersAdminClient,
  getMembersAuthClient,
  requireMembersUser,
} from "@/app/dashboard/members/_lib/server";

export const MEMBER_PHOTOS_BUCKET = "member-photos";
export const MEMBER_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const MEMBER_PHOTO_SIGNED_URL_TTL_SECONDS = 60 * 30;
export const MEMBER_PHOTO_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type MemberPhotoProfile = {
  club_id: string | null;
  role: string | null;
  is_owner: boolean | null;
};

export type MemberPhotoAuthContext = {
  user: User;
  profile: MemberPhotoProfile;
  clubId: string;
  canManagePhotos: boolean;
  /** Admin client for club-scoped DB reads/writes (existing members pattern). */
  db: ReturnType<typeof createMembersAdminClient>;
  /** Authenticated user client for Storage operations under RLS. */
  storage: ReturnType<typeof createMembersAuthClient>;
};

/** Manager-equivalent gate — same roles as canManageClub / isClubManagerProfile. */
export function canManageMemberPhotos(profile: MemberPhotoProfile) {
  return isClubManagerProfile(profile);
}

export async function getMemberPhotoAuthContext(): Promise<MemberPhotoAuthContext> {
  const user = await requireMembersUser();
  const db = getMembersAdminClient();
  const storage = getMembersAuthClient();

  const { data: profile, error } = await db
    .from("profiles")
    .select("club_id, role, is_owner")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!profile?.club_id) {
    throw new Error("Club not found for the authenticated user.");
  }

  const normalized: MemberPhotoProfile = {
    club_id: profile.club_id,
    role: profile.role ?? null,
    is_owner: profile.is_owner ?? null,
  };

  return {
    user,
    profile: normalized,
    clubId: profile.club_id,
    canManagePhotos: canManageMemberPhotos(normalized),
    db,
    storage,
  };
}

export async function requireMemberPhotoWriteAccess() {
  const context = await getMemberPhotoAuthContext();

  if (!context.canManagePhotos) {
    throw new Error(
      "You do not have permission to manage member photos for this club."
    );
  }

  return context;
}

export function buildMemberPhotoObjectPath(
  clubId: string,
  memberId: number | string,
  originalFileName: string
) {
  const extension =
    originalFileName.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ||
    "jpg";
  const safeBase =
    originalFileName
      .replace(/\.[^/.]+$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "photo";

  return `${clubId}/${memberId}/${Date.now()}-${safeBase}.${extension}`;
}

export function isMemberPhotoPathOwnedByClub(
  path: string,
  clubId: string,
  memberId: number | string
) {
  const expectedPrefix = `${clubId}/${memberId}/`;
  return (
    path.startsWith(expectedPrefix) &&
    !path.includes("..") &&
    path.split("/").length >= 3
  );
}

export function validateMemberPhotoFile(file: File | Blob, fileName?: string) {
  const name = fileName || ("name" in file ? file.name : "photo");
  const type = file.type;

  if (
    !MEMBER_PHOTO_ALLOWED_MIME_TYPES.includes(
      type as (typeof MEMBER_PHOTO_ALLOWED_MIME_TYPES)[number]
    )
  ) {
    return {
      ok: false as const,
      message: "Only JPEG, PNG, or WebP images are allowed.",
    };
  }

  if (file.size <= 0 || file.size > MEMBER_PHOTO_MAX_BYTES) {
    return {
      ok: false as const,
      message: "Image must be between 1 byte and 5 MB.",
    };
  }

  return { ok: true as const, fileName: name, contentType: type };
}

export async function createMemberPhotoSignedUrl(
  storage: ReturnType<typeof createMembersAuthClient>,
  photoPath: string | null | undefined
) {
  if (!photoPath) {
    return null;
  }

  const { data, error } = await storage.storage
    .from(MEMBER_PHOTOS_BUCKET)
    .createSignedUrl(photoPath, MEMBER_PHOTO_SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

export async function createMemberPhotoSignedUrls(
  storage: ReturnType<typeof createMembersAuthClient>,
  photoPaths: Array<string | null | undefined>
) {
  const uniquePaths = Array.from(
    new Set(photoPaths.filter((path): path is string => Boolean(path)))
  );

  const urlByPath = new Map<string, string>();

  if (uniquePaths.length === 0) {
    return urlByPath;
  }

  const { data, error } = await storage.storage
    .from(MEMBER_PHOTOS_BUCKET)
    .createSignedUrls(uniquePaths, MEMBER_PHOTO_SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    return urlByPath;
  }

  for (const entry of data) {
    if (entry.path && entry.signedUrl && !entry.error) {
      urlByPath.set(entry.path, entry.signedUrl);
    }
  }

  return urlByPath;
}

export async function removeMemberPhotoObject(
  storage: ReturnType<typeof createMembersAuthClient>,
  photoPath: string
) {
  const { error } = await storage.storage
    .from(MEMBER_PHOTOS_BUCKET)
    .remove([photoPath]);

  return error;
}
