export const COACH_LICENSE_WARNING_DAYS = 30;
export const COACH_LICENSE_DOCUMENT_BUCKET = "coach-license-documents";
export const COACH_LICENSE_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const COACH_LICENSE_SIGNED_URL_TTL_SECONDS = 60;
export const COACH_LICENSE_PAGE_SIZE = 50;

export const COACH_LICENSE_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type CoachLicenseStatus =
  | "active"
  | "expiring_soon"
  | "expired"
  | "no_expiration";

export type CoachLicenseDocumentMime =
  (typeof COACH_LICENSE_DOCUMENT_MIME_TYPES)[number];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function coachLicenseStatus(
  expirationDate: string | null | undefined,
  today: string,
  warningDays: number = COACH_LICENSE_WARNING_DAYS
): CoachLicenseStatus {
  if (!expirationDate) {
    return "no_expiration";
  }
  if (expirationDate < today) {
    return "expired";
  }
  if (daysBetween(today, expirationDate) <= warningDays) {
    return "expiring_soon";
  }
  return "active";
}

export function daysUntilExpiration(
  expirationDate: string | null | undefined,
  today: string
): number | null {
  if (!expirationDate) {
    return null;
  }
  return daysBetween(today, expirationDate);
}

export function clubLocalDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function daysBetween(start: string, end: string) {
  const startMs = Date.parse(`${start}T00:00:00Z`);
  const endMs = Date.parse(`${end}T00:00:00Z`);
  return Math.round((endMs - startMs) / 86_400_000);
}

export function validateLicenseDates(issueDate: string, expirationDate: string | null) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    return { ok: false as const, message: "Enter a valid issue date." };
  }
  if (expirationDate && !/^\d{4}-\d{2}-\d{2}$/.test(expirationDate)) {
    return { ok: false as const, message: "Enter a valid expiration date." };
  }
  if (expirationDate && expirationDate < issueDate) {
    return {
      ok: false as const,
      message: "Expiration date cannot be before the issue date.",
    };
  }
  return { ok: true as const };
}

export function detectLicenseDocumentMime(bytes: Uint8Array): CoachLicenseDocumentMime | null {
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return "application/pdf";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function sanitizeLicenseFilename(originalName: string) {
  const base = originalName.split(/[/\\]/).pop() || "document";
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^-+|-+$/g, "");
  return (cleaned || "document").slice(0, 80);
}

export function validateLicenseDocument(input: {
  bytes: Uint8Array;
  fileName: string;
  declaredType?: string | null;
}) {
  if (input.bytes.byteLength <= 0 || input.bytes.byteLength > COACH_LICENSE_DOCUMENT_MAX_BYTES) {
    return {
      ok: false as const,
      message: "Document must be between 1 byte and 10 MB.",
    };
  }

  const detected = detectLicenseDocumentMime(input.bytes);
  if (!detected) {
    return {
      ok: false as const,
      message: "Only PDF, JPEG, PNG, or WebP documents are allowed.",
    };
  }

  if (
    input.declaredType &&
    input.declaredType !== "application/octet-stream" &&
    input.declaredType !== detected
  ) {
    return {
      ok: false as const,
      message: "The file content does not match the declared document type.",
    };
  }

  return {
    ok: true as const,
    mimeType: detected,
    fileName: sanitizeLicenseFilename(input.fileName),
    fileSize: input.bytes.byteLength,
  };
}

export function buildLicenseDocumentPath(input: {
  clubId: string;
  coachId: string;
  licenseId: string;
  fileName: string;
  uniqueId: string;
}) {
  const safeName = sanitizeLicenseFilename(input.fileName);
  return `${input.clubId}/${input.coachId}/${input.licenseId}/${input.uniqueId}-${safeName}`;
}

export function isLicenseDocumentPathOwned(input: {
  path: string;
  clubId: string;
  coachId: string;
  licenseId: string;
}) {
  if (
    !UUID_PATTERN.test(input.clubId) ||
    !UUID_PATTERN.test(input.coachId) ||
    !UUID_PATTERN.test(input.licenseId) ||
    input.path.includes("..") ||
    input.path.startsWith("/")
  ) {
    return false;
  }

  const prefix = `${input.clubId}/${input.coachId}/${input.licenseId}/`;
  return input.path.startsWith(prefix) && input.path.split("/").length === 4;
}

export function licenseStatusLabel(status: CoachLicenseStatus) {
  if (status === "expiring_soon") return "Expiring Soon";
  if (status === "no_expiration") return "No Expiration";
  if (status === "expired") return "Expired";
  return "Active";
}
