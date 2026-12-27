export const COACH_PHOTOS_BUCKET = "member-photos";
export const COACH_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const COACH_PHOTO_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateCoachPhotoFile(file: File | Blob, fileName?: string) {
  const name = fileName || ("name" in file ? file.name : "photo");
  const type = file.type;

  if (
    !COACH_PHOTO_ALLOWED_MIME_TYPES.includes(
      type as (typeof COACH_PHOTO_ALLOWED_MIME_TYPES)[number]
    )
  ) {
    return {
      ok: false as const,
      message: "Only JPEG, PNG, or WebP images are allowed.",
    };
  }

  if (file.size <= 0 || file.size > COACH_PHOTO_MAX_BYTES) {
    return {
      ok: false as const,
      message: "Image must be between 1 byte and 5 MB.",
    };
  }

  return { ok: true as const, fileName: name, contentType: type };
}

export function buildCoachPhotoObjectPath(
  clubId: string,
  coachId: string,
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

  return `${clubId}/coaches/${coachId}/${Date.now()}-${safeBase}.${extension}`;
}

export function isCoachPhotoPathOwnedByClub(
  path: string,
  clubId: string,
  coachId: string
) {
  if (!UUID_PATTERN.test(coachId) || path.includes("..")) {
    return false;
  }

  const expectedPrefix = `${clubId}/coaches/${coachId}/`;
  return path.startsWith(expectedPrefix) && path.split("/").length >= 4;
}
