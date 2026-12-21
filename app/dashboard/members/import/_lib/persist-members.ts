/**
 * Members Import 1.6 — dedicated bulk member persistence helpers.
 *
 * HARD RULES
 * ----------
 * - NEVER call createMember / auth.admin / invite. createMember couples Auth
 *   profile resolution and is unsuitable for bulk import.
 * - IMPORT_PRODUCTION_WRITES_ENABLED must remain false for this milestone.
 *   Live inserts require the gate AND import_members_batch RPC (draft SQL).
 * - club_id on any live write must be server-derived (requireClubManager /
 *   getDashboardAccess) — never trust a client-supplied club id alone.
 * - Empty external_code / oib → null (not "") so partial unique indexes work.
 * - OIB stays a string (preserve leading zeros); do not numeric-coerce.
 * - Preserve Croatian characters (č/ć/š/ž/đ) — no ASCII folding.
 * - While the gate is false: never call the RPC; dry-run planning only.
 * - Future live mode must call RPC with the user session client
 *   (createMembersAuthClient) — not bare service_role.
 *
 * EMAIL UNIQUENESS (members_email_key)
 * ------------------------------------
 * Production HAS members_email_key (global unique on members.email;
 * owner-confirmed). Import uses email disposition (email-disposition.ts):
 * unique-in-batch → members.email; shared-in-batch → family_contact_email
 * with members.email null *explicitly reported* — NEVER strip or blank
 * email just to make an insert succeed. Ambiguous → review.
 * Atomic batch fails closed on unique_violation. Do not drop members_email_key.
 * family_contact_email column migration is a separate SQL prerequisite.
 *
 * See: IMPORT_1_6_INTERFACE.md
 */

import {
  applyEmailDispositionToPayload,
  resolveBatchEmailAssignments,
  toRowEmailDisposition,
  type EmailDispositionAssignment,
} from "./email-disposition";
import {
  IMPORT_MEMBERS_BATCH_MAX_ROWS,
  recomputeImportBatchFingerprint,
  type ImportBatchFingerprintRow,
  type ImportRunId,
} from "./idempotency";
import {
  IMPORT_AUTHORIZATION_EXPIRED_MESSAGE,
  IMPORT_CLIENT_FAILURE_MESSAGE,
  sanitizeImportClientMessage,
  stripUnsafeImportRpcFields,
} from "./import-error-text";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportExecutionMode,
  type ImportMemberPersistPayload,
  type ImportRow,
} from "./types";

/** Draft RPC name — docs/migrations/members-import-1-6-bulk-rpc-draft.sql */
export const IMPORT_MEMBERS_BATCH_RPC = "import_members_batch";

export { IMPORT_MEMBERS_BATCH_MAX_ROWS };

/**
 * Optional family_contact_email for Agent 1 disposition compatibility.
 * Base ImportMemberPersistPayload may not include it yet — treat as additive.
 */
export type ImportMemberPersistPayloadWithContact = ImportMemberPersistPayload & {
  family_contact_email?: string | null;
  email_disposition?: string;
};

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
 * Prefer an explicit batch assignment; else a *trusted* row.emailDisposition
 * (see isTrustedImportEmailDisposition); else classify the row alone.
 */
export function resolveRowEmailDisposition(
  row: ImportRow,
  assignment?: EmailDispositionAssignment
): EmailDispositionAssignment {
  if (assignment) return assignment;

  return (
    resolveBatchEmailAssignments([
      {
        rowNumber: row.rowNumber,
        email: row.mapped.email,
        emailDisposition: row.emailDisposition,
      },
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
 * Build live RPC items for an idempotent retry: selected rows with required
 * names, ignoring roster eligibility (EXACT_MATCH after a prior commit).
 * Uses the same batch email disposition rules as persistImportMembersBatch so
 * shared contacts keep a matching fingerprint for RPC replay.
 */
export function planImportMemberLiveRetryItems(params: {
  clubId: string;
  rows: readonly ImportRow[];
}): Array<{
  rowNumber: number;
  payload: ImportMemberPersistPayloadWithContact;
}> {
  const assignments = resolveBatchEmailAssignments(
    params.rows.map((row) => ({
      rowNumber: row.rowNumber,
      email: row.mapped.email,
      emailDisposition: row.emailDisposition,
    }))
  );

  const items: Array<{
    rowNumber: number;
    payload: ImportMemberPersistPayloadWithContact;
  }> = [];

  for (let index = 0; index < params.rows.length; index += 1) {
    const row = params.rows[index]!;
    if (!row.selected) continue;
    const first = blankIdentityToNull(row.mapped.first_name);
    const last = blankIdentityToNull(row.mapped.last_name);
    if (!first || !last) continue;
    items.push({
      rowNumber: row.rowNumber,
      payload: buildImportMemberPayload(
        row,
        params.clubId,
        assignments[index]
      ) as ImportMemberPersistPayloadWithContact,
    });
  }

  return items;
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

/** Map a planned payload (+ row number) into RPC fingerprint row shape. */
export function toImportBatchFingerprintRow(
  rowNumber: number,
  payload: ImportMemberPersistPayloadWithContact
): ImportBatchFingerprintRow {
  return {
    row_number: rowNumber,
    first_name: payload.first_name,
    last_name: payload.last_name,
    email: payload.email,
    family_contact_email: payload.family_contact_email ?? null,
    phone: payload.phone,
    date_of_birth: payload.date_of_birth,
    external_code: payload.external_code,
    oib: payload.oib,
    gender: payload.gender,
    address: payload.address,
  };
}

export type ImportMembersBatchRpcArgs = {
  p_run_id: ImportRunId;
  p_rows: Array<
    Record<string, string | number | boolean | null> & { row_number: number }
  >;
  p_payload_fingerprint: string;
};

/**
 * Build args for public.import_members_batch.
 * club_id is intentionally omitted from p_rows (server-derived in RPC).
 * Does not invoke the RPC — callers must respect the write gate.
 */
export function buildImportMembersBatchRpcArgs(params: {
  runId: ImportRunId;
  clubId: string;
  /** Eligible outcomes with payloads (import_as_new dry-run plans). */
  items: ReadonlyArray<{
    rowNumber: number;
    payload: ImportMemberPersistPayloadWithContact;
  }>;
}): ImportMembersBatchRpcArgs {
  if (params.items.length > IMPORT_MEMBERS_BATCH_MAX_ROWS) {
    throw new Error(
      `Import batch exceeds first-release cap of ${IMPORT_MEMBERS_BATCH_MAX_ROWS} rows.`
    );
  }

  const fingerprintRows = params.items.map((item) =>
    toImportBatchFingerprintRow(item.rowNumber, item.payload)
  );
  const p_payload_fingerprint = recomputeImportBatchFingerprint({
    clubId: params.clubId,
    rows: fingerprintRows,
  });

  const p_rows = params.items.map(({ rowNumber, payload }) => {
    const familyContact =
      "family_contact_email" in payload
        ? (payload.family_contact_email ?? null)
        : null;
    return {
      row_number: rowNumber,
      first_name: payload.first_name,
      last_name: payload.last_name,
      email: payload.email,
      family_contact_email: familyContact,
      phone: payload.phone,
      date_of_birth: payload.date_of_birth,
      external_code: payload.external_code,
      oib: payload.oib,
      gender: payload.gender,
      address: payload.address,
      active: true as const,
    };
  });

  return {
    p_run_id: params.runId,
    p_rows,
    p_payload_fingerprint,
  };
}

export type ImportMembersBatchLiveResult = {
  ok: boolean;
  persisted: boolean;
  code: string;
  message: string;
  /** Raw RPC jsonb when a live call occurs (future). */
  rpcResult?: unknown;
};

/**
 * Map import_members_batch jsonb / PostgREST error into a live result.
 * Preserves RPC `code` / `message` (fingerprint_mismatch, in_progress, …).
 */
export function interpretImportMembersBatchRpcResult(params: {
  data: unknown;
  error?: { message: string; code?: string } | null;
}): ImportMembersBatchLiveResult {
  if (params.error) {
    // PostgREST message can be a raw database error. Log the code only.
    console.info("[members-import] rpc transport error", {
      code: params.error.code ?? null,
    });
    return {
      ok: false,
      persisted: false,
      code: "import_failed",
      message: IMPORT_CLIENT_FAILURE_MESSAGE,
    };
  }

  const safeData = stripUnsafeImportRpcFields(params.data);
  const body =
    safeData != null && typeof safeData === "object"
      ? (safeData as { ok?: unknown; code?: unknown; message?: unknown })
      : null;
  const ok = body?.ok === true;
  const rpcCode =
    typeof body?.code === "string" && body.code.trim().length > 0
      ? body.code.trim()
      : null;
  const rpcMessage =
    typeof body?.message === "string" && body.message.trim().length > 0
      ? sanitizeImportClientMessage(body.message)
      : null;

  if (rpcCode === "club_authorization_expired") {
    return {
      ok: false,
      persisted: false,
      code: rpcCode,
      message: IMPORT_AUTHORIZATION_EXPIRED_MESSAGE,
      rpcResult: safeData,
    };
  }

  return {
    ok,
    persisted: ok,
    code: rpcCode ?? (ok ? "completed" : "import_failed"),
    message:
      rpcMessage ??
      (ok
        ? "Atomic import_members_batch completed."
        : IMPORT_CLIENT_FAILURE_MESSAGE),
    rpcResult: safeData,
  };
}

/**
 * Minimal RPC client surface so unit tests can stub without Supabase.
 * Live path MUST use the authenticated user session — not service_role.
 */
export type ImportMembersBatchRpcClient = {
  rpc: (
    fn: string,
    args: ImportMembersBatchRpcArgs
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
};

/**
 * Future live invoke of import_members_batch.
 *
 * Calls RPC only when authorizationAccepted is true (server clock and the
 * approved payload already passed). Otherwise persisted:false.
 * The user-session client is createMembersAuthClient() — never service_role.
 * The database write gate is still enforced inside import_members_batch.
 */
export async function invokeImportMembersBatchLive(params: {
  args: ImportMembersBatchRpcArgs;
  /** User-session Supabase client (authenticated). Required when gate is on. */
  rpcClient?: ImportMembersBatchRpcClient | null;
  /**
   * True only after the server time-limited production authorization passed.
   * The permanent constant is not an enable switch.
   */
  authorizationAccepted?: boolean;
}): Promise<ImportMembersBatchLiveResult> {
  if (params.authorizationAccepted !== true) {
    return {
      ok: false,
      persisted: false,
      code: "writes_disabled",
      message:
        "IMPORT_PRODUCTION_WRITES_ENABLED=false — refusing import_members_batch RPC.",
    };
  }

  if (!params.rpcClient) {
    return {
      ok: false,
      persisted: false,
      code: "rpc_client_unavailable",
      message:
        "Live import requires an authenticated user-session RPC client (not service_role).",
    };
  }

  if (params.args.p_rows.length > IMPORT_MEMBERS_BATCH_MAX_ROWS) {
    return {
      ok: false,
      persisted: false,
      code: "row_cap_exceeded",
      message: `p_rows exceeds first-release cap of ${IMPORT_MEMBERS_BATCH_MAX_ROWS}.`,
    };
  }

  const { data, error } = await params.rpcClient.rpc(
    IMPORT_MEMBERS_BATCH_RPC,
    params.args
  );

  return interpretImportMembersBatchRpcResult({ data, error });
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

  // Defence-in-depth: only NEW + import_as_new may enter the member payload.
  // Parent plan status is ignored (member-only Import 1.7).
  if (
    row.duplicateClass !== "NEW" ||
    row.plannedAction !== "import_as_new"
  ) {
    return {
      eligible: false,
      status: "skipped",
      detail:
        row.duplicateClass !== "NEW"
          ? `Duplicate class ${row.duplicateClass} is not persist-eligible.`
          : `Planned action ${row.plannedAction} is not persist-eligible.`,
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
 * Never calls import_members_batch.
 *
 * Live path (gate true, future): atomic import_members_batch via user session
 * (see invokeImportMembersBatchLive) — never createMember / service_role.
 * Failures are all-or-nothing (no partial success).
 */
export function persistImportMembersBatch(
  request: PersistImportMembersBatchRequest
): PersistImportMembersBatchResult {
  const mode = resolvePersistMode(request.mode);
  const rows = request.rows ?? [];
  const outcomes: PersistImportMemberRowOutcome[] = [];

  // Batch-aware disposition: trusted pipeline values when consistent with the
  // submitted batch; otherwise classifyEmailDispositions on the whole batch.
  const dispositions = resolveBatchEmailAssignments(
    rows.map((row) => ({
      rowNumber: row.rowNumber,
      email: row.mapped.email,
      emailDisposition: row.emailDisposition,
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

    // Gate unexpectedly true without async RPC wiring in this sync planner:
    // refuse rather than createMember / Auth / partial client inserts.
    // Callers must use invokeImportMembersBatchLive with user-session client.
    outcomes.push({
      rowNumber: row.rowNumber,
      persisted: false,
      status: "failed",
      payload,
      detail:
        "Live member import requires invokeImportMembersBatchLive (atomic RPC); refusing createMember / Auth / non-atomic inserts.",
    });
  }

  const wouldInsert = outcomes.filter((o) => o.status === "dry_run").length;
  // Structural: sync planner never persists. Live writes only via RPC helper.
  const persisted = false;

  if (persisted && !IMPORT_PRODUCTION_WRITES_ENABLED) {
    throw new Error(
      "Refusing persistImportMembersBatch result with persisted=true while IMPORT_PRODUCTION_WRITES_ENABLED is false."
    );
  }

  const message = IMPORT_PRODUCTION_WRITES_ENABLED
    ? [
        "Write gate is on but sync persistImportMembersBatch does not insert.",
        "Use invokeImportMembersBatchLive with createMembersAuthClient (not service_role).",
        `Planned eligible payloads: ${outcomes.filter((o) => o.payload).length}.`,
      ].join(" ")
    : [
        "IMPORT_PRODUCTION_WRITES_ENABLED=false — no member rows inserted; RPC not called.",
        "Persist planning uses dedicated payloads only (never createMember / auth.admin / invite).",
        "Future live path: import_members_batch via user session + server-derived club_id.",
        "Production members_email_key — shared contacts use family_contact_email disposition; never strip email.",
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
      detail:
        sanitizeImportClientMessage(error.message ?? "") || "Insert failed.",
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
