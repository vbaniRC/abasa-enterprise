/**
 * Members Import 1.6 — email disposition classifier (Agent 1).
 *
 * Production has members_email_key (global unique on members.email). Club-scoped
 * unique email does NOT solve siblings sharing one contact address. This module
 * classifies each source email within a batch so dry-run / persist payloads
 * place unique member emails on members.email and shared contacts on
 * members.family_contact_email (non-unique) — never silently NULL email to
 * bypass uniqueness.
 *
 * Pure functions only. No Auth, parents, or DB writes.
 *
 * See: IMPORT_1_6_INTERFACE.md
 */

import { normalizeEmail } from "./duplicates";
import type {
  ImportEmailDisposition,
  ImportMemberPersistPayload,
  ImportRowEmailDisposition,
  ValidationIssue,
} from "./types";

/** Minimal row shape needed to classify within a batch. */
export type EmailDispositionInput = {
  rowNumber: number;
  email: string | null | undefined;
};

export type EmailDispositionAssignment = ImportRowEmailDisposition & {
  /** members.email when disposition=member_email; else null. */
  email: string | null;
  /** members.family_contact_email when disposition=family_contact; else null. */
  family_contact_email: string | null;
};

function trimSource(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Plausible email shape (same bar as validate.ts). Ambiguous / malformed
 * values → review — do not auto-assign members.email or family_contact_email.
 */
export function isPlausibleImportEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function reportNoteFor(
  disposition: ImportEmailDisposition,
  sourceEmail: string | null,
  sharedBatchCount: number
): string {
  switch (disposition) {
    case "none":
      return "No source email; members.email and family_contact_email stay null.";
    case "member_email":
      return `Unique-in-batch email → members.email (source preserved: ${sourceEmail}).`;
    case "family_contact":
      return (
        `Shared-in-batch email (${sharedBatchCount} rows) → members.family_contact_email; ` +
        `members.email set null explicitly (not a silent discard). Source preserved: ${sourceEmail}.`
      );
    case "review":
      return (
        `Ambiguous email ownership/format → review; neither members.email nor ` +
        `family_contact_email auto-assigned. Source preserved for reporting: ${sourceEmail}.`
      );
  }
}

/**
 * Classify source emails for an entire import batch.
 *
 * Rules (clear, exclusive):
 * - empty / whitespace → `none`
 * - non-empty but not plausible → `review` (keep source in report fields)
 * - plausible + appears once in batch → `member_email`
 * - plausible + appears 2+ times (normalized) → `family_contact`
 *
 * Order of results matches input order. Does not consult the DB roster;
 * existing members_email_key conflicts remain persist-time blockers for
 * member_email rows (never strip email to retry).
 */
export function classifyEmailDispositions(
  rows: EmailDispositionInput[]
): EmailDispositionAssignment[] {
  const sources = rows.map((row) => ({
    rowNumber: row.rowNumber,
    sourceEmail: trimSource(row.email),
  }));

  const shareCounts = new Map<string, number>();
  for (const entry of sources) {
    if (!entry.sourceEmail) continue;
    if (!isPlausibleImportEmail(entry.sourceEmail)) continue;
    const key = normalizeEmail(entry.sourceEmail);
    if (!key) continue;
    shareCounts.set(key, (shareCounts.get(key) ?? 0) + 1);
  }

  return sources.map((entry) => {
    const sourceEmail = entry.sourceEmail;

    if (!sourceEmail) {
      return {
        disposition: "none",
        sourceEmail: null,
        normalizedEmail: null,
        sharedBatchCount: 0,
        reportNote: reportNoteFor("none", null, 0),
        email: null,
        family_contact_email: null,
      };
    }

    if (!isPlausibleImportEmail(sourceEmail)) {
      return {
        disposition: "review",
        sourceEmail,
        normalizedEmail: normalizeEmail(sourceEmail),
        sharedBatchCount: 0,
        reportNote: reportNoteFor("review", sourceEmail, 0),
        email: null,
        family_contact_email: null,
      };
    }

    const normalizedEmail = normalizeEmail(sourceEmail);
    if (!normalizedEmail) {
      return {
        disposition: "review",
        sourceEmail,
        normalizedEmail: null,
        sharedBatchCount: 0,
        reportNote: reportNoteFor("review", sourceEmail, 0),
        email: null,
        family_contact_email: null,
      };
    }

    const sharedBatchCount = shareCounts.get(normalizedEmail) ?? 1;

    if (sharedBatchCount >= 2) {
      return {
        disposition: "family_contact",
        sourceEmail,
        normalizedEmail,
        sharedBatchCount,
        reportNote: reportNoteFor(
          "family_contact",
          sourceEmail,
          sharedBatchCount
        ),
        email: null,
        family_contact_email: normalizedEmail,
      };
    }

    return {
      disposition: "member_email",
      sourceEmail,
      normalizedEmail,
      sharedBatchCount: 1,
      reportNote: reportNoteFor("member_email", sourceEmail, 1),
      email: normalizedEmail,
      family_contact_email: null,
    };
  });
}

/**
 * True when a client/pipeline emailDisposition is safe to trust for persist:
 * - claimed normalizedEmail must match mapped.email (and sourceEmail when set)
 * - `review` only when mapped email is implausible (classifier rule)
 * - `member_email` only when the submitted batch does not share that email
 * - `family_contact` when submitted share ≥ 2 or pipeline sharedBatchCount ≥ 2
 *
 * Stale / altered / inconsistent dispositions are rejected so callers reclassify.
 */
export function isTrustedImportEmailDisposition(params: {
  mappedEmail: string | null | undefined;
  disposition: ImportRowEmailDisposition | null | undefined;
  /** How many rows in the submitted batch share this normalized email. */
  submittedBatchShareCount?: number;
}): boolean {
  const d = params.disposition;
  if (!d) return false;

  const mappedRaw = trimSource(params.mappedEmail);
  const mappedNorm = normalizeEmail(params.mappedEmail);
  const claimedNorm = normalizeEmail(d.normalizedEmail);
  const sourceNorm = normalizeEmail(d.sourceEmail);
  const submittedShare = params.submittedBatchShareCount ?? 1;

  if (d.disposition === "none") {
    return mappedNorm == null && claimedNorm == null && sourceNorm == null;
  }

  if (mappedNorm == null || claimedNorm == null) return false;
  if (mappedNorm !== claimedNorm) return false;
  if (sourceNorm != null && sourceNorm !== mappedNorm) return false;

  if (d.disposition === "review") {
    // Never trust review for a plausible address — that would drop the email.
    return mappedRaw != null && !isPlausibleImportEmail(mappedRaw);
  }

  if (d.disposition === "member_email") {
    // Shared-in-submitted-batch must not keep members.email.
    return submittedShare < 2;
  }

  if (d.disposition === "family_contact") {
    // Full-file sibling share (pipeline) or submitted-batch share.
    return submittedShare >= 2 || d.sharedBatchCount >= 2;
  }

  return false;
}

/** Row shape for batch disposition resolution (mapped email + optional pipeline). */
export type BatchEmailAssignmentInput = EmailDispositionInput & {
  emailDisposition?: ImportRowEmailDisposition | null;
};

/**
 * Resolve per-row email assignments for a submitted batch.
 * Prefers trusted pipeline dispositions; otherwise classifies the batch together.
 */
export function resolveBatchEmailAssignments(
  rows: readonly BatchEmailAssignmentInput[]
): EmailDispositionAssignment[] {
  const shareCounts = new Map<string, number>();
  for (const row of rows) {
    const raw = trimSource(row.email);
    if (!raw || !isPlausibleImportEmail(raw)) continue;
    const key = normalizeEmail(raw);
    if (!key) continue;
    shareCounts.set(key, (shareCounts.get(key) ?? 0) + 1);
  }

  const fallback = classifyEmailDispositions(
    rows.map((row) => ({ rowNumber: row.rowNumber, email: row.email }))
  );

  return rows.map((row, index) => {
    const key = normalizeEmail(row.email);
    const submittedBatchShareCount = key ? (shareCounts.get(key) ?? 0) : 0;
    const disposition = row.emailDisposition;

    if (
      isTrustedImportEmailDisposition({
        mappedEmail: row.email,
        disposition,
        submittedBatchShareCount,
      })
    ) {
      const d = disposition!;
      return {
        ...d,
        email: d.disposition === "member_email" ? d.normalizedEmail : null,
        family_contact_email:
          d.disposition === "family_contact" ? d.normalizedEmail : null,
      };
    }

    return fallback[index]!;
  });
}

/** Strip payload column fields — keep the ImportRow reporting shape. */
export function toRowEmailDisposition(
  assignment: EmailDispositionAssignment
): ImportRowEmailDisposition {
  return {
    disposition: assignment.disposition,
    sourceEmail: assignment.sourceEmail,
    normalizedEmail: assignment.normalizedEmail,
    sharedBatchCount: assignment.sharedBatchCount,
    reportNote: assignment.reportNote,
  };
}

/**
 * Validation issues that make disposition explicit in dry-run / preview.
 * Never silent: family_contact and review always surface a coded note.
 */
export function emailDispositionIssues(
  assignment: EmailDispositionAssignment
): ValidationIssue[] {
  switch (assignment.disposition) {
    case "none":
      return [];
    case "member_email":
      return [
        {
          field: "email",
          severity: "info",
          code: "email_disposition_member_email",
          message: assignment.reportNote,
        },
      ];
    case "family_contact":
      return [
        {
          field: "email",
          severity: "warning",
          code: "email_disposition_family_contact",
          message: assignment.reportNote,
        },
      ];
    case "review":
      return [
        {
          field: "email",
          severity: "warning",
          code: "email_disposition_review",
          message: assignment.reportNote,
        },
      ];
  }
}

/** Apply disposition columns onto a persist payload skeleton. */
export function applyEmailDispositionToPayload(
  base: Omit<
    ImportMemberPersistPayload,
    "email" | "family_contact_email" | "email_disposition"
  >,
  assignment: EmailDispositionAssignment
): ImportMemberPersistPayload {
  return {
    ...base,
    email: assignment.email,
    family_contact_email: assignment.family_contact_email,
    email_disposition: assignment.disposition,
  };
}
