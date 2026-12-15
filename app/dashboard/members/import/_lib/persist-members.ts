/**
 * Members Import 1.6 — dedicated bulk member persistence helpers (Agent 1).
 *
 * HARD RULES
 * ----------
 * - NEVER call createMember / auth.admin / invite. createMember couples Auth
 *   profile resolution and is unsuitable for bulk import.
 * - IMPORT_PRODUCTION_WRITES_ENABLED must remain false for this milestone.
 *   Live inserts require the gate AND a dedicated insert/RPC path.
 * - club_id on any live write must be server-derived (requireClubManager /
 *   getDashboardAccess) — never trust a client-supplied club id alone.
 * - Empty external_code / oib → null (not "") so partial unique indexes work.
 * - OIB stays a string (preserve leading zeros); do not numeric-coerce.
 * - Preserve Croatian characters (č/ć/š/ž/đ) — no ASCII folding.
 *
 * EMAIL UNIQUENESS (members_email_key)
 * ------------------------------------
 * Production HAS members_email_key (global unique on members.email;
 * owner-confirmed). Import uses email disposition (email-disposition.ts):
 * unique-in-batch → members.email; shared-in-batch → family_contact_email
 * with members.email null *explicitly reported* — NEVER strip or blank
 * email just to make an insert succeed. Ambiguous → review.
 * Do not drop members_email_key in this milestone.
 *
 * See: IMPORT_1_6_INTERFACE.md
 */

import {
  applyEmailDispositionToPayload,
  classifyEmailDispositions,
  toRowEmailDisposition,
  type EmailDispositionAssignment,
} from "./email-disposition";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportExecutionMode,
  type ImportMemberPersistPayload,
  type ImportRow,
} from "./types";

/** Constraint kinds we map from Postgres unique violations (23505). */
export type ImportUniqueConstraintKind =
  | "oib"
  | "external_code"
  | "email"
  | "identity";

export type PersistImportMemberRowOutcome = {
  rowNumber: number;
  /** Always false while IMPORT_PRODUCTION_WRITES_ENABLED is false. */
  persisted: boolean;
  status: "dry_run" | "skipped" | "failed" | "imported";
  /** Would-be insert payload (null when row is skipped / not eligible). */
  payload: ImportMemberPersistPayload | null;
  detail?: string;
  constraint?: ImportUniqueConstraintKind;
};

export type PersistImportMembersBatchRequest = {
  /**
   * Club scope for payload planning. On a future live path this MUST be the
   * server-resolved club_id only — never a client-trusted value alone.
   */
  clubId: string;
  rows: ImportRow[];
  mode?: ImportExecutionMode;
};

export type PersistImportMembersBatchResult = {
  mode: ImportExecutionMode;
  /** Always false while the production write gate is off. */
  persisted: boolean;
  outcomes: PersistImportMemberRowOutcome[];
  message: string;
};

/**
 * Blank / whitespace-only → null. Preserves non-empty strings as-is
 * (leading zeros, Croatian diacritics, internal spacing after trim edges).
 */
export function blankIdentityToNull(
  value: string | null | undefined
): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Resolve email disposition for a single row.
 * Prefer an explicit batch assignment; else row.emailDisposition; else
 * classify the row alone (unique → member_email).
 */
export function resolveRowEmailDisposition(
  row: ImportRow,
  assignment?: EmailDispositionAssignment
): EmailDispositionAssignment {
  if (assignment) return assignment;

  if (row.emailDisposition) {
    const d = row.emailDisposition;
    return {
      ...d,
      email: d.disposition === "member_email" ? d.normalizedEmail : null,
      family_contact_email:
        d.disposition === "family_contact" ? d.normalizedEmail : null,
    };
  }

  return (
    classifyEmailDispositions([
      { rowNumber: row.rowNumber, email: row.mapped.email },
    ])[0] ?? {
      disposition: "none",
      sourceEmail: null,
      normalizedEmail: null,
      sharedBatchCount: 0,
      reportNote: "No source email; members.email and family_contact_email stay null.",
      email: null,
      family_contact_email: null,
    }
  );
}

/**
 * Build a persistable members insert payload from a mapped import row.
 * Does not touch Auth, invitations, or createMember.
 * Email columns follow Import 1.6 disposition (never silent email NULL).
 */
export function buildImportMemberPayload(
  row: ImportRow,
  clubId: string,
  assignment?: EmailDispositionAssignment
): ImportMemberPersistPayload {
  const firstName = blankIdentityToNull(row.mapped.first_name) ?? "";
  const lastName = blankIdentityToNull(row.mapped.last_name) ?? "";
  const disposition = resolveRowEmailDisposition(row, assignment);

  return applyEmailDispositionToPayload(
    {
      club_id: clubId,
      first_name: firstName,
      last_name: lastName,
      phone: blankIdentityToNull(row.mapped.phone),
      date_of_birth: blankIdentityToNull(row.mapped.date_of_birth),
      // NULL if blank so partial unique indexes (external_code / oib) apply.
      external_code: blankIdentityToNull(row.mapped.external_code),
      // Text OIB — preserve leading zeros; never Number()/parseInt.
      oib: blankIdentityToNull(row.mapped.oib),
      gender: blankIdentityToNull(row.mapped.gender),
      address: blankIdentityToNull(row.mapped.address),
      active: true,
    },
    disposition
  );
}

/**
 * Map a Postgres unique_violation (23505) to a per-row failure kind.
 * Detects OIB / external_code / email (including members_email_key if present
 * in production). Never recommends stripping email.
 */
export function mapUniqueConstraintError(error: {
  code?: string;
  message?: string;
  details?: string;
  constraint?: string;
}): { constraint: ImportUniqueConstraintKind; message: string } | null {
  if (error.code !== "23505") {
    return null;
  }

  const blob = [
    error.constraint ?? "",
    error.message ?? "",
    error.details ?? "",
  ]
    .join(" ")
    .toLowerCase();

  if (
    blob.includes("members_email_key") ||
    blob.includes("email_key") ||
    (blob.includes("email") && blob.includes("unique"))
  ) {
    return {
      constraint: "email",
      message:
        "Unique email constraint blocked this row (members_email_key). Email was not stripped — use family_contact disposition for shared contacts or resolve the conflict before import.",
    };
  }

  if (blob.includes("oib")) {
    return {
      constraint: "oib",
      message: "A member with this OIB already exists in this club.",
    };
  }

  if (blob.includes("external_code")) {
    return {
      constraint: "external_code",
      message: "A member with this external code already exists in this club.",
    };
  }

  return {
    constraint: "identity",
    message:
      "A unique identity constraint blocked this row (email was not modified).",
  };
}

function resolvePersistMode(
  requested: ImportExecutionMode | undefined
): ImportExecutionMode {
  const mode = requested ?? "dry_run";
  if (!IMPORT_PRODUCTION_WRITES_ENABLED) {
    return mode === "disabled_production" ? "disabled_production" : "dry_run";
  }
  return mode;
}

function rowEligibleForPersist(row: ImportRow): {
  eligible: boolean;
  status: PersistImportMemberRowOutcome["status"];
  detail: string;
} {
  if (!row.selected) {
    return {
      eligible: false,
      status: "skipped",
      detail: "Row not selected for import.",
    };
  }

  if (
    row.duplicateClass === "INVALID" ||
    row.issues.some((issue) => issue.severity === "error")
  ) {
    return {
      eligible: false,
      status: "failed",
      detail: "Row failed validation and was not persisted.",
    };
  }

  if (row.plannedAction !== "import_as_new") {
    return {
      eligible: false,
      status: "skipped",
      detail: `Planned action ${row.plannedAction} is not persist-eligible.`,
    };
  }

  const first = blankIdentityToNull(row.mapped.first_name);
  const last = blankIdentityToNull(row.mapped.last_name);
  if (!first || !last) {
    return {
      eligible: false,
      status: "failed",
      detail: "first_name and last_name are required for member insert.",
    };
  }

  return {
    eligible: true,
    status: "dry_run",
    detail: "Would insert as new member (dry run; not persisted).",
  };
}

/**
 * Plan (and, only when the write gate is on, eventually perform) bulk member
 * inserts for eligible import rows.
 *
 * While IMPORT_PRODUCTION_WRITES_ENABLED === false (current): returns dry-run
 * outcomes with persisted:false and would-be payloads for tests / UI.
 *
 * Live path (gate true, future): would insert using server club_id only via a
 * dedicated bulk insert / RPC — never createMember. Unique violations
 * (OIB / code / email) map to per-row failures without dropping email.
 */
export function persistImportMembersBatch(
  request: PersistImportMembersBatchRequest
): PersistImportMembersBatchResult {
  const mode = resolvePersistMode(request.mode);
  const rows = request.rows ?? [];
  const outcomes: PersistImportMemberRowOutcome[] = [];

  // Batch-scope disposition so siblings sharing a contact get family_contact.
  const dispositions = classifyEmailDispositions(
    rows.map((row) => ({
      rowNumber: row.rowNumber,
      email: row.mapped.email,
    }))
  );

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    const assignment = dispositions[index]!;
    const eligibility = rowEligibleForPersist(row);

    if (!eligibility.eligible) {
      outcomes.push({
        rowNumber: row.rowNumber,
        persisted: false,
        status: eligibility.status,
        payload: null,
        detail: eligibility.detail,
      });
      continue;
    }

    const payload = buildImportMemberPayload(row, request.clubId, assignment);
    // Annotate row for callers that inspect dry-run planning (non-mutating copy
    // is not required — persist planning is a terminal step).
    row.emailDisposition = toRowEmailDisposition(assignment);

    const dispositionDetail =
      assignment.disposition === "member_email"
        ? eligibility.detail
        : `${eligibility.detail} ${assignment.reportNote}`;

    if (!IMPORT_PRODUCTION_WRITES_ENABLED) {
      outcomes.push({
        rowNumber: row.rowNumber,
        persisted: false,
        status: "dry_run",
        payload,
        detail: dispositionDetail,
      });
      continue;
    }

    // Defensive unreachable path while the gate stays false: refuse inserts
    // rather than coupling to createMember / Auth. Agent 2 RPC draft owns the
    // eventual atomic live insert; this helper must not half-write.
    outcomes.push({
      rowNumber: row.rowNumber,
      persisted: false,
      status: "failed",
      payload,
      detail:
        "Live member import insert path is not wired in this milestone (refusing createMember / Auth coupling).",
    });
  }

  const wouldInsert = outcomes.filter((o) => o.status === "dry_run").length;
  const persisted = false;

  const message = [
    "IMPORT_PRODUCTION_WRITES_ENABLED=false — no member rows inserted.",
    "Persist planning uses dedicated payloads only (never createMember / auth.admin / invite).",
    "Live path would use server-derived club_id only.",
    "Production has members_email_key — shared contacts use family_contact_email disposition; never strip email.",
    `Dry-run would-insert count: ${wouldInsert}.`,
  ].join(" ");

  return {
    mode,
    persisted,
    outcomes,
    message,
  };
}

/**
 * Apply a synthetic / captured unique violation to a planned outcome.
 * Used by tests and by a future live insert loop — never strips email.
 */
export function applyUniqueConstraintFailure(
  outcome: PersistImportMemberRowOutcome,
  error: {
    code?: string;
    message?: string;
    details?: string;
    constraint?: string;
  }
): PersistImportMemberRowOutcome {
  const mapped = mapUniqueConstraintError(error);
  if (!mapped) {
    return {
      ...outcome,
      persisted: false,
      status: "failed",
      detail: error.message ?? "Insert failed.",
      // Keep payload (including email) intact for diagnostics.
    };
  }

  return {
    ...outcome,
    persisted: false,
    status: "failed",
    constraint: mapped.constraint,
    detail: mapped.message,
    // payload retained — email must not be stripped to retry.
  };
}
