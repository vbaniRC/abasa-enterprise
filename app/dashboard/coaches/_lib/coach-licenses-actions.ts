"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";
import {
  buildLicenseDocumentPath,
  COACH_LICENSE_DOCUMENT_BUCKET,
  COACH_LICENSE_PAGE_SIZE,
  COACH_LICENSE_SIGNED_URL_TTL_SECONDS,
  isLicenseDocumentPathOwned,
  validateLicenseDates,
  validateLicenseDocument,
  type CoachLicenseStatus,
} from "@/app/dashboard/coaches/_lib/coach-licenses";
import { coachLicenseMessages } from "@/app/dashboard/coaches/_lib/coach-licenses-i18n";
import { isFailure } from "@/app/dashboard/coaches/_lib/coach-input";

type UntypedClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  storage: {
    from: (bucket: string) => {
      upload: (
        path: string,
        body: Buffer,
        options: { contentType: string; upsert: boolean }
      ) => Promise<{ error: { message: string } | null }>;
      remove: (paths: string[]) => Promise<{ error: { message: string } | null }>;
      createSignedUrl: (
        path: string,
        expiresIn: number,
        options?: { download?: string | boolean }
      ) => Promise<{ data: { signedUrl: string } | null; error: { message: string } | null }>;
    };
  };
};

export type CoachLicenseRow = {
  id: string;
  coachId: string;
  coachName: string;
  name: string;
  licenseType: string;
  issuer: string;
  licenseNumber: string | null;
  issueDate: string;
  expirationDate: string | null;
  archivedAt: string | null;
  predecessorLicenseId: string | null;
  status: CoachLicenseStatus;
  daysUntilExpiration: number | null;
  documents: Array<{ id: string; originalFilename: string }>;
};

export type CoachLicenseSummary = {
  total: number;
  active: number;
  expiringSoon: number;
  expired: number;
  noExpiration: number;
};

export type CoachLicenseDocumentRow = {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  archivedAt: string | null;
  replacedByDocumentId: string | null;
};

export type CoachLicenseAuditRow = {
  id: string;
  action: string;
  actorId: string;
  reason: string | null;
  createdAt: string;
};

function authClient(): UntypedClient {
  return getMembersAuthClient() as unknown as UntypedClient;
}

function schemaMissing(message: string | undefined) {
  return Boolean(
    message && /coach_licenses|coach_license_|schema cache|does not exist/i.test(message)
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function nullableText(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

function mapLicense(value: unknown): CoachLicenseRow | null {
  const row = asRecord(value);
  if (!row || typeof row.id !== "string") {
    return null;
  }
  const status = text(row.status);
  return {
    id: row.id,
    coachId: text(row.coach_id),
    coachName: text(row.coach_name),
    name: text(row.name),
    licenseType: text(row.license_type),
    issuer: text(row.issuing_organization),
    licenseNumber: nullableText(row.license_number),
    issueDate: text(row.issue_date),
    expirationDate: nullableText(row.expiration_date),
    archivedAt: nullableText(row.archived_at),
    predecessorLicenseId: nullableText(row.predecessor_license_id),
    status:
      status === "expiring_soon" ||
      status === "expired" ||
      status === "no_expiration"
        ? status
        : "active",
    daysUntilExpiration:
      typeof row.days_until_expiration === "number" ? row.days_until_expiration : null,
    documents: Array.isArray(row.documents)
      ? row.documents.flatMap((item) => {
          const document = asRecord(item);
          if (!document || typeof document.id !== "string") return [];
          return [{
            id: document.id,
            originalFilename: text(document.original_filename),
          }];
        })
      : [],
  };
}

function revalidateLicenses(coachId?: string, licenseId?: string) {
  revalidatePath("/dashboard/coaches/licenses");
  if (coachId) {
    revalidatePath(`/dashboard/coaches/${coachId}`);
  }
  if (licenseId) {
    revalidatePath(`/dashboard/coaches/licenses/${licenseId}`);
  }
}

export async function listCoachLicenses(input: {
  coachId?: string;
  status?: string;
  licenseType?: string;
  expiresWithinDays?: string;
  archived?: string;
  page?: string;
  pageSize?: number;
}) {
  const access = await requireClubManager();
  const copy = coachLicenseMessages();
  if (!access.clubId) {
    return {
      ok: false as const,
      available: false,
      message: "Club not found.",
      rows: [] as CoachLicenseRow[],
      summary: emptySummary(),
      page: 1,
      pageCount: 1,
      total: 0,
    };
  }

  const page = Math.max(Number(input.page || "1") || 1, 1);
  const expires = input.expiresWithinDays ? Number(input.expiresWithinDays) : null;
  const { data, error } = await authClient().rpc("list_coach_licenses", {
    p_coach_id: input.coachId || null,
    p_status: input.status && input.status !== "all" ? input.status : null,
    p_license_type: input.licenseType || null,
    p_expires_within_days: Number.isFinite(expires) ? expires : null,
    p_archived: input.archived || "current",
    p_page: page,
    p_page_size: Math.min(Math.max(input.pageSize || COACH_LICENSE_PAGE_SIZE, 1), 100),
  });

  if (error) {
    return {
      ok: false as const,
      available: !schemaMissing(error.message),
      message: schemaMissing(error.message) ? copy.unavailable : "Could not load licenses.",
      rows: [] as CoachLicenseRow[],
      summary: emptySummary(),
      page,
      pageCount: 1,
      total: 0,
    };
  }

  const payload = asRecord(data);
  if (!payload || payload.ok !== true) {
    return {
      ok: false as const,
      available: true,
      message: text(payload?.message) || "Could not load licenses.",
      rows: [] as CoachLicenseRow[],
      summary: emptySummary(),
      page,
      pageCount: 1,
      total: 0,
    };
  }

  const rows = Array.isArray(payload.licenses)
    ? payload.licenses.map(mapLicense).filter((row): row is CoachLicenseRow => Boolean(row))
    : [];
  const summaryRaw = asRecord(payload.summary);
  const pageSize = Math.min(Math.max(input.pageSize || COACH_LICENSE_PAGE_SIZE, 1), 100);
  const total = typeof payload.total === "number" ? payload.total : rows.length;

  return {
    ok: true as const,
    available: true,
    message: null,
    rows,
    summary: {
      total: Number(summaryRaw?.total ?? 0),
      active: Number(summaryRaw?.active ?? 0),
      expiringSoon: Number(summaryRaw?.expiring_soon ?? 0),
      expired: Number(summaryRaw?.expired ?? 0),
      noExpiration: Number(summaryRaw?.no_expiration ?? 0),
    },
    page,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    total,
    today: text(payload.today),
    warningDays: typeof payload.warning_days === "number" ? payload.warning_days : 30,
  };
}

function emptySummary(): CoachLicenseSummary {
  return { total: 0, active: 0, expiringSoon: 0, expired: 0, noExpiration: 0 };
}

export async function getCoachLicenseDetail(licenseId: string) {
  await requireClubManager();
  const { data, error } = await authClient().rpc("get_coach_license", {
    p_license_id: licenseId,
  });
  if (error) {
    return {
      ok: false as const,
      message: schemaMissing(error.message)
        ? coachLicenseMessages().unavailable
        : "Could not load this license.",
    };
  }
  const payload = asRecord(data);
  if (!payload || payload.ok !== true) {
    return { ok: false as const, message: text(payload?.message) || "License not found." };
  }

  const license = mapLicense(payload.license);
  const detail = asRecord(payload.license);
  if (!license || !detail) {
    return { ok: false as const, message: "License not found." };
  }

  const documents = Array.isArray(payload.documents)
    ? payload.documents.flatMap((item) => {
        const row = asRecord(item);
        if (!row || typeof row.id !== "string") return [];
        return [{
          id: row.id,
          originalFilename: text(row.original_filename),
          mimeType: text(row.mime_type),
          fileSize: Number(row.file_size ?? 0),
          uploadedAt: text(row.uploaded_at),
          archivedAt: nullableText(row.archived_at),
          replacedByDocumentId: nullableText(row.replaced_by_document_id),
        } satisfies CoachLicenseDocumentRow];
      })
    : [];

  const audit = Array.isArray(payload.audit)
    ? payload.audit.flatMap((item) => {
        const row = asRecord(item);
        if (!row || typeof row.id !== "string") return [];
        return [{
          id: row.id,
          action: text(row.action),
          actorId: text(row.actor_id),
          reason: nullableText(row.reason),
          createdAt: text(row.created_at),
        } satisfies CoachLicenseAuditRow];
      })
    : [];

  return {
    ok: true as const,
    license: {
      ...license,
      notes: nullableText(detail.notes),
    },
    documents,
    audit,
  };
}

function readLicenseForm(formData: FormData) {
  const issueDate = String(formData.get("issueDate") || "");
  const expirationRaw = String(formData.get("expirationDate") || "").trim();
  const expirationDate = expirationRaw || null;
  const dates = validateLicenseDates(issueDate, expirationDate);
  if (!dates.ok) {
    return { ok: false as const, message: dates.message };
  }
  return {
    ok: true as const,
    coachId: String(formData.get("coachId") || ""),
    name: String(formData.get("name") || ""),
    licenseType: String(formData.get("licenseType") || ""),
    issuer: String(formData.get("issuer") || ""),
    licenseNumber: String(formData.get("licenseNumber") || ""),
    issueDate,
    expirationDate,
    notes: String(formData.get("notes") || ""),
    confirmDuplicate: String(formData.get("confirmDuplicate") || "") === "true",
  };
}

export async function createCoachLicenseAction(formData: FormData) {
  await requireClubManager();
  const parsed = readLicenseForm(formData);
  if (isFailure(parsed)) {
    return parsed;
  }

  const { data, error } = await authClient().rpc("create_coach_license", {
    p_coach_id: parsed.coachId,
    p_name: parsed.name,
    p_license_type: parsed.licenseType,
    p_issuing_organization: parsed.issuer,
    p_license_number: parsed.licenseNumber,
    p_issue_date: parsed.issueDate,
    p_expiration_date: parsed.expirationDate,
    p_notes: parsed.notes,
    p_confirm_duplicate: parsed.confirmDuplicate,
  });

  const payload = asRecord(data);
  if (error || !payload || payload.ok !== true) {
    return {
      ok: false as const,
      code: text(payload?.code) || "error",
      message: error?.message || text(payload?.message) || "Could not save the license.",
    };
  }

  const licenseId = text(payload.license_id);
  const file = formData.get("document");
  if (file instanceof File && file.size > 0 && licenseId) {
    const uploaded = await uploadCoachLicenseDocumentAction(licenseId, file);
    if (!uploaded.ok) {
      revalidateLicenses(parsed.coachId, licenseId);
      return {
        ok: true as const,
        licenseId,
        documentWarning: true as const,
        message: `License saved, but the document was not attached. ${uploaded.message}`,
      };
    }
  }

  revalidateLicenses(parsed.coachId, licenseId);
  return { ok: true as const, licenseId, message: "License saved." };
}

export async function updateCoachLicenseAction(formData: FormData) {
  await requireClubManager();
  const licenseId = String(formData.get("licenseId") || "");
  const parsed = readLicenseForm(formData);
  if (isFailure(parsed)) {
    return parsed;
  }

  const { data, error } = await authClient().rpc("update_coach_license", {
    p_license_id: licenseId,
    p_name: parsed.name,
    p_license_type: parsed.licenseType,
    p_issuing_organization: parsed.issuer,
    p_license_number: parsed.licenseNumber,
    p_issue_date: parsed.issueDate,
    p_expiration_date: parsed.expirationDate,
    p_notes: parsed.notes,
    p_confirm_duplicate: parsed.confirmDuplicate,
  });
  const payload = asRecord(data);
  if (error || !payload || payload.ok !== true) {
    return {
      ok: false as const,
      code: text(payload?.code) || "error",
      message: error?.message || text(payload?.message) || "Could not update the license.",
    };
  }
  revalidateLicenses(parsed.coachId, licenseId);
  return { ok: true as const, message: "License updated." };
}

export async function renewCoachLicenseAction(formData: FormData) {
  await requireClubManager();
  const licenseId = String(formData.get("licenseId") || "");
  const issueDate = String(formData.get("issueDate") || "");
  const expirationDate = String(formData.get("expirationDate") || "").trim() || null;
  const dates = validateLicenseDates(issueDate, expirationDate);
  if (isFailure(dates)) {
    return { ok: false as const, message: dates.message };
  }

  const { data, error } = await authClient().rpc("renew_coach_license", {
    p_license_id: licenseId,
    p_issue_date: issueDate,
    p_expiration_date: expirationDate,
    p_license_number: String(formData.get("licenseNumber") || ""),
    p_notes: String(formData.get("notes") || ""),
    p_reason: String(formData.get("reason") || ""),
  });
  const payload = asRecord(data);
  if (error || !payload || payload.ok !== true) {
    return {
      ok: false as const,
      message: error?.message || text(payload?.message) || "Could not renew the license.",
    };
  }
  const nextId = text(payload.license_id);
  revalidateLicenses(undefined, nextId);
  return { ok: true as const, licenseId: nextId, message: "License renewed." };
}

export async function archiveCoachLicenseAction(formData: FormData) {
  await requireClubManager();
  const licenseId = String(formData.get("licenseId") || "");
  const { data, error } = await authClient().rpc("archive_coach_license", {
    p_license_id: licenseId,
    p_reason: String(formData.get("reason") || ""),
  });
  const payload = asRecord(data);
  if (error || !payload || payload.ok !== true) {
    return {
      ok: false as const,
      message: error?.message || text(payload?.message) || "Could not archive the license.",
    };
  }
  revalidateLicenses(undefined, licenseId);
  return { ok: true as const, message: "License archived." };
}

export async function uploadCoachLicenseDocumentAction(
  licenseId: string,
  file: File,
  replaceDocumentId?: string
) {
  const access = await requireClubManager();
  if (!access.clubId) {
    return { ok: false as const, message: "Club not found." };
  }

  const detail = await getCoachLicenseDetail(licenseId);
  if (!detail.ok) {
    return { ok: false as const, message: detail.message };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validated = validateLicenseDocument({
    bytes,
    fileName: file.name,
    declaredType: file.type,
  });
  if (!validated.ok) {
    return validated;
  }

  const path = buildLicenseDocumentPath({
    clubId: access.clubId,
    coachId: detail.license.coachId,
    licenseId,
    fileName: validated.fileName,
    uniqueId: randomUUID(),
  });

  if (
    !isLicenseDocumentPathOwned({
      path,
      clubId: access.clubId,
      coachId: detail.license.coachId,
      licenseId,
    })
  ) {
    return { ok: false as const, message: "Document path is not valid." };
  }

  const client = authClient();
  const uploaded = await client.storage
    .from(COACH_LICENSE_DOCUMENT_BUCKET)
    .upload(path, Buffer.from(bytes), {
      contentType: validated.mimeType,
      upsert: false,
    });

  if (uploaded.error) {
    return { ok: false as const, message: "The document could not be uploaded." };
  }

  const registered = await client.rpc("register_coach_license_document", {
    p_license_id: licenseId,
    p_storage_path: path,
    p_original_filename: validated.fileName,
    p_mime_type: validated.mimeType,
    p_file_size: validated.fileSize,
    p_replace_document_id: replaceDocumentId || null,
  });
  const payload = asRecord(registered.data);
  if (registered.error || !payload || payload.ok !== true) {
    await client.storage.from(COACH_LICENSE_DOCUMENT_BUCKET).remove([path]);
    return {
      ok: false as const,
      message:
        text(payload?.message) ||
        "The document was uploaded, then removed because the record could not be saved.",
    };
  }

  revalidateLicenses(detail.license.coachId, licenseId);
  return { ok: true as const, message: "Document saved." };
}

export async function attachCoachLicenseDocumentAction(formData: FormData) {
  const licenseId = String(formData.get("licenseId") || "");
  const file = formData.get("document");
  if (!(file instanceof File) || file.size <= 0) {
    return { ok: false as const, message: "Choose a document to upload." };
  }
  return uploadCoachLicenseDocumentAction(licenseId, file);
}

export async function replaceCoachLicenseDocumentAction(formData: FormData) {
  const licenseId = String(formData.get("licenseId") || "");
  const documentId = String(formData.get("documentId") || "");
  const file = formData.get("document");
  if (!(file instanceof File) || file.size <= 0) {
    return { ok: false as const, message: "Choose a document to upload." };
  }
  return uploadCoachLicenseDocumentAction(licenseId, file, documentId);
}

export async function archiveCoachLicenseDocumentAction(formData: FormData) {
  await requireClubManager();
  const documentId = String(formData.get("documentId") || "");
  const licenseId = String(formData.get("licenseId") || "");
  const { data, error } = await authClient().rpc("archive_coach_license_document", {
    p_document_id: documentId,
    p_reason: String(formData.get("reason") || "Archived from license record"),
  });
  const payload = asRecord(data);
  if (error || !payload || payload.ok !== true) {
    return {
      ok: false as const,
      message: error?.message || text(payload?.message) || "Could not archive the document.",
    };
  }
  revalidateLicenses(undefined, licenseId);
  return { ok: true as const, message: "Document archived." };
}

export async function createCoachLicenseDocumentUrl(documentId: string, download = false) {
  const access = await requireClubManager();
  if (!access.clubId) {
    return { ok: false as const, message: "Club not found." };
  }

  const { data, error } = await authClient().rpc("get_coach_license_document_access", {
    p_document_id: documentId,
  });
  const payload = asRecord(data);
  if (error || !payload || payload.ok !== true) {
    return {
      ok: false as const,
      message: error?.message || text(payload?.message) || "Document is not available.",
    };
  }

  const path = text(payload.storage_path);
  const licenseId = text(payload.license_id);
  const detail = await getCoachLicenseDetail(licenseId);
  if (
    !detail.ok ||
    !isLicenseDocumentPathOwned({
      path,
      clubId: access.clubId,
      coachId: detail.license.coachId,
      licenseId,
    })
  ) {
    return { ok: false as const, message: "Document is not available." };
  }

  const signed = await authClient()
    .storage.from(COACH_LICENSE_DOCUMENT_BUCKET)
    .createSignedUrl(
      path,
      COACH_LICENSE_SIGNED_URL_TTL_SECONDS,
      download ? { download: text(payload.original_filename) || true } : undefined
    );

  if (signed.error || !signed.data?.signedUrl) {
    return { ok: false as const, message: "A temporary document link could not be created." };
  }

  return {
    ok: true as const,
    url: signed.data.signedUrl,
    fileName: text(payload.original_filename),
    expiresIn: COACH_LICENSE_SIGNED_URL_TTL_SECONDS,
  };
}
