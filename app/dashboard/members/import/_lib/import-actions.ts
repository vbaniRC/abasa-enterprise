"use server";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import { headers } from "next/headers";
import {
  createMembersAuthClient,
  getMembersAdminClient,
} from "@/app/dashboard/members/_lib/server";

import {
  type ExistingMemberCandidate,
} from "./duplicates";
import {
  executeMemberImport,
  executeMemberImportLiveRpc,
} from "./execute";
import {
  evaluateGeneralLiveWindow,
  generalLiveWindowRefusal,
  IMPORT_AUTHORIZATION_INACTIVE_MESSAGE,
  readGeneralLiveWindowEnv,
  readGeneralMemberImportMode,
  resolveMemberImportLiveGate,
} from "./general-member-import";
import {
  decideOneMemberLiveRpc,
  parseOneMemberGuardStatus,
} from "./one-member-live-guard";
import { sanitizeImportClientMessage } from "./import-error-text";
import { createImportRunId, isValidImportRunId } from "./idempotency";
import {
  buildImportMembersBatchRpcArgs,
  IMPORT_MEMBERS_BATCH_MAX_ROWS,
  IMPORT_MEMBERS_BATCH_RPC,
  interpretImportMembersBatchRpcResult,
  persistImportMembersBatch,
  planImportMemberLiveRetryItems,
  type ImportMemberPersistPayloadWithContact,
  type ImportMembersBatchLiveResult,
  type ImportMembersBatchRpcClient,
} from "./persist-members";
import {
  evaluateProductionLiveAuthorization,
  explainProductionLivePayloadMismatch,
  isApprovedProductionLivePayload,
  isClosedDatabaseImportGate,
  productionLiveRefusalRecord,
  readProductionLiveAuthorizationEnv,
  type ProductionLiveAuthorizationReason,
} from "./production-live-authorization";
import {
  parseManualResolutionEnvelope,
  prepareResolvedMemberPayload,
} from "./manual-resolution";
import {
  findDuplicateImportRowNumbers,
  prepareImportRowsForExecute,
} from "./preflight-recheck";
import {
  blockTestLiveImportResult,
  evaluateTestLiveImportRequest,
  isAuxiliaryTestLiveImportContext,
  isBlockedTestLiveImport,
  isTestOnlyApplicationGateEnabled,
  readTestLiveImportServerEnv,
} from "./test-live-import";
import {
  IMPORT_PRODUCTION_WRITES_ENABLED,
  type ImportExecutionResult,
  type ImportRunId,
} from "./types";

export type RunMemberImportLiveResult =
  | { ok: true; persisted: boolean; message: string; runId: string }
  | { ok: false; persisted: false; message: string; code: string; runId?: string };

export type RunMemberImportDryRunResult =
  | { ok: true; result: ImportExecutionResult }
  | { ok: false; message: string };

export type LoadImportExistingMembersResult =
  | { ok: true; members: ExistingMemberCandidate[] }
  | { ok: false; message: string };

const MAX_SELECTED_ROWS_JSON_CHARS = 2_000_000;
const MAX_EXISTING_MEMBERS = 5000;

/** Roster incomplete / INVALID — never skip, even on retry. */
function isHardPreflightBlockReason(reason: string): boolean {
  return (
    /validation errors/i.test(reason) ||
    /Roster incomplete|fail-closed/i.test(reason)
  );
}

/**
 * Block reasons expected after a prior successful insert of the same rows
 * (strong or soft identity hits). Retry with the prior runId may proceed to
 * RPC ledger replay for these; first attempts still refuse.
 */
function isPostImportCollisionBlockReason(reason: string): boolean {
  return (
    /exact match/i.test(reason) ||
    /possible duplicate/i.test(reason) ||
    /needs review/i.test(reason) ||
    /update-existing is unavailable/i.test(reason) ||
    /planned action is/i.test(reason)
  );
}

/** Safe client text. The raw preflight reason stays on the server. */
const DUPLICATE_LIVE_REFUSAL =
  "An exact match already exists for this member. It was not imported again.";
const MANUAL_DECISION_REFUSAL =
  "Live import was refused because one or more rows still need a manual decision. No member was imported.";

function liveCollisionRefusal(blockedRows: Array<{ reason: string }>): {
  code: "duplicate" | "preflight_blocked";
  message: string;
} {
  const exactMatchOnly =
    blockedRows.length > 0 &&
    blockedRows.every((block) => /exact match/i.test(block.reason));
  if (exactMatchOnly) {
    return { code: "duplicate", message: DUPLICATE_LIVE_REFUSAL };
  }
  return { code: "preflight_blocked", message: MANUAL_DECISION_REFUSAL };
}

type ExistingMemberRow = {
  id: number;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  oib: string | null;
  external_code: string | null;
};

/**
 * Club-manager load of existing members for Import 1.2 duplicate matching.
 *
 * Authz: getDashboardAccess → canManageClub + server clubId.
 * Caps at MAX_EXISTING_MEMBERS. Aggregate-only logging (no PII).
 */
export async function loadImportExistingMembers(): Promise<LoadImportExistingMembersResult> {
  const access = await getDashboardAccess();

  if (!access.canManageClub || !access.clubId) {
    return {
      ok: false,
      message: "You do not have permission to import members for this club.",
    };
  }

  const clubId = access.clubId;
  const supabase = getMembersAdminClient();

  const { count, error: countError } = await supabase
    .from("members")
    .select("id", { count: "exact", head: true })
    .eq("club_id", clubId);

  if (countError) {
    console.info("[members-import] loadImportExistingMembers count failed", {
      clubIdPresent: Boolean(clubId),
      errorCode: countError.code ?? null,
    });
    return {
      ok: false,
      message: "Could not load existing members for duplicate detection.",
    };
  }

  const total = count ?? 0;
  if (total > MAX_EXISTING_MEMBERS) {
    console.info("[members-import] loadImportExistingMembers capped", {
      clubIdPresent: Boolean(clubId),
      total,
      max: MAX_EXISTING_MEMBERS,
    });
    return {
      ok: false,
      message: `This club has ${total} members; duplicate detection currently supports up to ${MAX_EXISTING_MEMBERS}. Contact support before importing.`,
    };
  }

  const { data, error } = await supabase
    .from("members")
    .select(
      "id, first_name, last_name, email, phone, date_of_birth, oib, external_code"
    )
    .eq("club_id", clubId)
    .order("id", { ascending: true })
    .limit(MAX_EXISTING_MEMBERS);

  if (error) {
    console.info("[members-import] loadImportExistingMembers failed", {
      clubIdPresent: Boolean(clubId),
      errorCode: error.code ?? null,
    });
    return {
      ok: false,
      message: "Could not load existing members for duplicate detection.",
    };
  }

  const rows = (data ?? []) as ExistingMemberRow[];
  if (rows.length < total) {
    // API max_rows or other silent truncation — refuse partial roster.
    console.info("[members-import] loadImportExistingMembers truncated", {
      clubIdPresent: Boolean(clubId),
      total,
      returned: rows.length,
    });
    return {
      ok: false,
      message:
        "Could not load the full member roster for duplicate detection. Try again or contact support.",
    };
  }

  const members: ExistingMemberCandidate[] = rows.map((row) => ({
    id: row.id,
    first_name: row.first_name,
    last_name: row.last_name,
    email: row.email,
    phone: row.phone,
    date_of_birth: row.date_of_birth,
    oib: row.oib ?? null,
    external_code: row.external_code ?? null,
  }));

  console.info("[members-import] loadImportExistingMembers", {
    clubIdPresent: Boolean(clubId),
    memberCount: members.length,
  });

  return { ok: true, members };
}

/**
 * Club-manager dry-run for Members Import.
 *
 * Authz: getDashboardAccess → canManageClub + server clubId.
 * Client-supplied club identifiers inside the payload are ignored.
 * Never persists while IMPORT_PRODUCTION_WRITES_ENABLED is false.
 */
export async function runMemberImportDryRun(
  selectedRowsJson: string
): Promise<RunMemberImportDryRunResult> {
  const access = await getDashboardAccess();

  if (!access.canManageClub || !access.clubId) {
    return {
      ok: false,
      message: "You do not have permission to import members for this club.",
    };
  }

  // Server-resolved club only — never trust a client club_id for authz/writes.
  const clubId = access.clubId;

  if (typeof selectedRowsJson !== "string") {
    return { ok: false, message: "Invalid import payload." };
  }

  if (selectedRowsJson.length > MAX_SELECTED_ROWS_JSON_CHARS) {
    return { ok: false, message: "Import payload is too large." };
  }

  const envelope = parseManualResolutionEnvelope(selectedRowsJson);
  if (envelope.ok === false) {
    return { ok: false, message: envelope.message };
  }

  const duplicateRowNumbers = findDuplicateImportRowNumbers(envelope.rows);
  if (duplicateRowNumbers.length > 0) {
    return {
      ok: false,
      message:
        "Import payload contains duplicate source row numbers; refuse dry-run.",
    };
  }

  // Belt-and-suspenders with execute.ts: flag is always false this milestone.
  void IMPORT_PRODUCTION_WRITES_ENABLED;

  // Fresh club roster. Manual decisions are revalidated before any payload.
  const loaded = await loadImportExistingMembers();
  const rosterComplete = loaded.ok === true;
  const existing = loaded.ok === true ? loaded.members : [];
  const runId = createImportRunId();

  if (!rosterComplete) {
    return {
      ok: false,
      message:
        loaded.ok === false
          ? loaded.message
          : "Could not load a complete club roster for preflight recheck.",
    };
  }

  const resolved = prepareResolvedMemberPayload({
    rows: envelope.rows,
    decisions: envelope.decisions,
    existingMembers: existing,
    recommendations: envelope.recommendations,
  });
  if (!resolved.assessment.admitPayload) {
    console.info("[members-import] manual resolution refused", {
      clubIdPresent: Boolean(clubId),
      rejected: resolved.assessment.rejected,
      confirmBlocked: resolved.assessment.confirmBlocked,
      pairCount: resolved.assessment.pairs.length,
      clusterCount: resolved.assessment.clusters.length,
    });
    return { ok: false, message: resolved.assessment.publicMessage };
  }

  const { preflight, rows: recheckedRows } = prepareImportRowsForExecute(
    resolved.rows,
    existing,
    { rosterComplete: true }
  );
  if (
    !preflight.ok ||
    preflight.blockedRows.length > 0 ||
    preflight.eligibleRowNumbers.length !== resolved.rows.length
  ) {
    console.info("[members-import] manual resolution recheck refused", {
      clubIdPresent: Boolean(clubId),
      blockedCount: preflight.blockedRows.length,
      eligibleCount: preflight.eligibleRowNumbers.length,
    });
    return {
      ok: false,
      message: "Server recheck refused the resolved member payload.",
    };
  }

  const result = executeMemberImport({
    clubId,
    rows: recheckedRows,
    mode: "dry_run",
  });
  result.canonicalFingerprint = envelope.fingerprint;

  // Surface preflight eligibility in the dry-run message (never persists).
  result.message = [
    result.message,
    `Preflight: ${preflight.eligibleRowNumbers.length} eligible new-member rows, ${preflight.blockedRows.length} blocked.`,
    `Import run id (idempotency placeholder): ${runId}.`,
  ].join(" ");

  // Aggregate-only log; no PII.
  console.info("[members-import] runMemberImportDryRun", {
    clubIdPresent: Boolean(clubId),
    persisted: result.persisted,
    imported: result.imported,
    skipped: result.skipped,
    failed: result.failed,
    needsReview: result.needsReview,
    preflightOk: preflight.ok,
    eligibleCount: preflight.eligibleRowNumbers.length,
    blockedCount: preflight.blockedRows.length,
    runIdPresent: Boolean(runId),
  });

  return { ok: true, result };
}

/**
 * Future live import entrypoint (Import 1.6).
 *
 * While IMPORT_PRODUCTION_WRITES_ENABLED is false: fail closed, never RPC,
 * never service_role writes. When enablement is approved, this path must call
 * import_members_batch through createMembersAuthClient() (user session) with
 * server-derived club_id from getDashboardAccess.
 *
 * Pass the same `runId` on retry so the bulk RPC can replay the committed
 * outcome instead of minting a second insert attempt.
 */
function logLiveAuthorizationRefusal(input: {
  reason: ProductionLiveAuthorizationReason;
  runId?: string | null;
  trustedHostPassed: boolean;
  expiryPassed: boolean;
  payloadApproved: boolean;
  rpcReached: boolean;
  mismatch?: string | null;
}): void {
  console.info(
    JSON.stringify(
      productionLiveRefusalRecord({
        now: new Date(),
        runId: input.runId,
        deploymentId: process.env.VERCEL_DEPLOYMENT_ID,
        reason: input.reason,
        trustedHostPassed: input.trustedHostPassed,
        expiryPassed: input.expiryPassed,
        payloadApproved: input.payloadApproved,
        rpcReached: input.rpcReached,
        mismatch: input.mismatch,
      })
    )
  );
}

export async function runMemberImportLive(
  selectedRowsJson: string,
  runId?: string | null,
  confirmation?: string | null
): Promise<RunMemberImportLiveResult> {
  const access = await getDashboardAccess();

  if (!access.canManageClub || !access.clubId) {
    logLiveAuthorizationRefusal({
      reason: "USER_UNAUTHORIZED",
      trustedHostPassed: false,
      expiryPassed: false,
      payloadApproved: false,
      rpcReached: false,
    });
    return {
      ok: false,
      persisted: false,
      code: "forbidden",
      message: "You do not have permission to import members for this club.",
    };
  }

  const clubId = access.clubId;
  // Client-supplied valid runId ⇒ idempotent retry (must reach RPC replay).
  const isClientRetry =
    typeof runId === "string" && isValidImportRunId(runId.trim());
  const resolvedRunId: ImportRunId = isClientRetry
    ? (runId!.trim() as ImportRunId)
    : createImportRunId();

  const now = new Date();
  const productionDecision = evaluateProductionLiveAuthorization(
    readProductionLiveAuthorizationEnv(process.env),
    now,
    headers()
  );
  const generalMode = readGeneralMemberImportMode(process.env);
  const generalWindow = evaluateGeneralLiveWindow(
    readGeneralLiveWindowEnv(process.env),
    now
  );
  const liveGate = resolveMemberImportLiveGate({
    general: generalMode,
    trustedHostPassed: productionDecision.trustedHostPassed,
    environmentMatched: productionDecision.environmentMatched,
    legacyActive: productionDecision.active,
    generalWindowActive: generalWindow === "active",
  });
  const generalAuthorization = liveGate === "general";
  if (liveGate === "emergency_stop") {
    logLiveAuthorizationRefusal({
      reason: "AUTHORIZATION_DISABLED",
      runId: resolvedRunId,
      trustedHostPassed: productionDecision.trustedHostPassed,
      expiryPassed: productionDecision.expiryPassed,
      payloadApproved: false,
      rpcReached: false,
    });
    return {
      ok: false,
      persisted: false,
      code: "writes_disabled",
      runId: resolvedRunId,
      message:
        "Member import is temporarily unavailable. Live RPC was not called.",
    };
  }
  if (liveGate === "refused") {
    const generalRefusal = generalMode.enabled
      ? (generalLiveWindowRefusal(generalWindow) ?? {
          code: "authorization_inactive" as const,
          message: IMPORT_AUTHORIZATION_INACTIVE_MESSAGE,
        })
      : null;
    logLiveAuthorizationRefusal({
      reason:
        generalMode.enabled && generalWindow === "expired"
          ? "AUTHORIZATION_EXPIRED"
          : productionDecision.reason === "authorized"
            ? "AUTHORIZATION_DISABLED"
            : productionDecision.reason,
      runId: resolvedRunId,
      trustedHostPassed: productionDecision.trustedHostPassed,
      expiryPassed: generalWindow === "active" && productionDecision.expiryPassed,
      payloadApproved: false,
      rpcReached: false,
    });
    return {
      ok: false,
      persisted: false,
      code: generalRefusal?.code ?? "writes_disabled",
      runId: resolvedRunId,
      message:
        generalRefusal?.message ??
        "Production live authorization is not active (IMPORT_PRODUCTION_WRITES_ENABLED=false). Live RPC was not called.",
    };
  }

  if (confirmation?.trim() !== "CONFIRM TEST LIVE IMPORT") {
    logLiveAuthorizationRefusal({
      reason: "OTHER_AUTHORIZATION_FAILURE",
      runId: resolvedRunId,
      trustedHostPassed: true,
      expiryPassed: true,
      payloadApproved: false,
      rpcReached: false,
    });
    return {
      ok: false,
      persisted: false,
      code: "confirmation_missing",
      runId: resolvedRunId,
      message: "Type CONFIRM TEST LIVE IMPORT before a live import. Live RPC was not called.",
    };
  }

  // --- Unreachable while gate is false (kept for future enablement) ---
  if (typeof selectedRowsJson !== "string") {
    return {
      ok: false,
      persisted: false,
      code: "invalid_payload",
      runId: resolvedRunId,
      message: "Invalid import payload.",
    };
  }

  if (selectedRowsJson.length > MAX_SELECTED_ROWS_JSON_CHARS) {
    return {
      ok: false,
      persisted: false,
      code: "invalid_payload",
      runId: resolvedRunId,
      message: "Import payload is too large.",
    };
  }

  const envelope = parseManualResolutionEnvelope(selectedRowsJson);
  if (envelope.ok === false) {
    return {
      ok: false,
      persisted: false,
      code: "invalid_payload",
      runId: resolvedRunId,
      message: envelope.message,
    };
  }

  const duplicateRowNumbers = findDuplicateImportRowNumbers(envelope.rows);
  if (duplicateRowNumbers.length > 0) {
    return {
      ok: false,
      persisted: false,
      code: "invalid_payload",
      runId: resolvedRunId,
      message:
        "Import payload contains duplicate source row numbers; refuse live import.",
    };
  }

  // Always run roster preflight — a client-supplied UUID alone must not bypass
  // duplicate / validation checks. Idempotent replay is allowed only when every
  // blocked row is an EXACT_MATCH (expected after a prior successful commit)
  // and the caller supplied the prior runId.
  const loaded = await loadImportExistingMembers();
  if (loaded.ok === false) {
    return {
      ok: false,
      persisted: false,
      code: "preflight_failed",
      runId: resolvedRunId,
      message: loaded.message,
    };
  }

  const resolved = prepareResolvedMemberPayload({
    rows: envelope.rows,
    decisions: envelope.decisions,
    existingMembers: loaded.members,
    recommendations: envelope.recommendations,
  });
  if (!resolved.assessment.admitPayload) {
    return {
      ok: false,
      persisted: false,
      code: "manual_resolution_rejected",
      runId: resolvedRunId,
      message: resolved.assessment.publicMessage,
    };
  }

  const rows = resolved.rows;
  const { preflight, rows: recheckedRows } = prepareImportRowsForExecute(
    rows,
    loaded.members,
    { rosterComplete: true }
  );

  if (!preflight.ok) {
    return {
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      runId: resolvedRunId,
      message: "Preflight blocked one or more rows; refusing live import.",
    };
  }

  const hardBlocks = preflight.blockedRows.filter((block) =>
    isHardPreflightBlockReason(block.reason)
  );
  if (hardBlocks.length > 0) {
    return {
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      runId: resolvedRunId,
      message: "Preflight blocked one or more rows; refusing live import.",
    };
  }

  const nonReplayableBlocks = preflight.blockedRows.filter(
    (block) => !isPostImportCollisionBlockReason(block.reason)
  );
  if (nonReplayableBlocks.length > 0) {
    return {
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      runId: resolvedRunId,
      message: "Preflight blocked one or more rows; refusing live import.",
    };
  }

  // A client-created run id is the first submission, not proof of a prior
  // commit. Roster collisions stop here and do not call the RPC.
  if (preflight.blockedRows.length > 0) {
    const refusal = liveCollisionRefusal(preflight.blockedRows);
    return {
      ok: false,
      persisted: false,
      code: refusal.code,
      runId: resolvedRunId,
      message: refusal.message,
    };
  }

  const plan = persistImportMembersBatch({
    clubId,
    rows: recheckedRows,
    mode: "live",
  });
  const items = plan.outcomes
    .filter((o) => o.payload != null)
    .map((o) => ({
      rowNumber: o.rowNumber,
      payload: o.payload!,
    }));

  if (generalAuthorization) {
    if (
      envelope.version !== 2 ||
      envelope.fingerprint == null ||
      envelope.confirmationFingerprint !== envelope.fingerprint
    ) {
      logLiveAuthorizationRefusal({
        reason: "OTHER_AUTHORIZATION_FAILURE",
        runId: resolvedRunId,
        trustedHostPassed: true,
        expiryPassed: productionDecision.expiryPassed,
        payloadApproved: false,
        rpcReached: false,
      });
      return {
        ok: false,
        persisted: false,
        code: "stale_plan",
        runId: resolvedRunId,
        message:
          "Review this import again before running it. Live RPC was not called.",
      };
    }
  } else if (!isApprovedProductionLivePayload(items)) {
    logLiveAuthorizationRefusal({
      reason: "PAYLOAD_NOT_APPROVED",
      runId: resolvedRunId,
      trustedHostPassed: true,
      expiryPassed: true,
      payloadApproved: false,
      rpcReached: false,
      mismatch: explainProductionLivePayloadMismatch(items),
    });
    return {
      ok: false,
      persisted: false,
      code: "payload_not_approved",
      runId: resolvedRunId,
      message:
        "This live authorization allows only the two approved test members. Live RPC was not called.",
    };
  }

  // User session — NOT getMembersAdminClient() / service_role.
  const sessionClient = createMembersAuthClient();
  if (generalAuthorization) {
    const statusResult = await (
      sessionClient.rpc as unknown as (
        fn: string
      ) => Promise<{ data: unknown; error: { message: string } | null }>
    )("member_import_one_member_guard_status");
    const oneMember = decideOneMemberLiveRpc({
      status: parseOneMemberGuardStatus(
        statusResult.data,
        statusResult.error != null
      ),
      items,
      clubId,
      runId: resolvedRunId,
    });
    if (oneMember.allow === false) {
      logLiveAuthorizationRefusal({
        reason:
          oneMember.code === "authorization_expired"
            ? "AUTHORIZATION_EXPIRED"
            : "PAYLOAD_NOT_APPROVED",
        runId: resolvedRunId,
        trustedHostPassed: true,
        expiryPassed: oneMember.code !== "authorization_expired",
        payloadApproved: false,
        rpcReached: false,
      });
      return {
        ok: false,
        persisted: false,
        code: oneMember.code,
        runId: resolvedRunId,
        message: oneMember.message,
      };
    }
  }
  const live = await executeMemberImportLiveRpc({
    clubId,
    items,
    runId: resolvedRunId,
    authorizationAccepted: true,
    rpcClient: {
      rpc: async (fn, args) => {
        const result = await sessionClient.rpc(
          fn as "import_members_batch",
          args as never
        );
        return {
          data: result.data,
          error: result.error
            ? { message: result.error.message, code: result.error.code }
            : null,
        };
      },
    },
  });

  if (live.persisted && liveGate !== "general" && liveGate !== "legacy") {
    throw new Error(
      "Refusing a persisted live import without an active server authorization."
    );
  }

  if (!live.ok || !live.persisted) {
    if (isClosedDatabaseImportGate(live)) {
      logLiveAuthorizationRefusal({
        reason: "DATABASE_GATE_CLOSED",
        runId: resolvedRunId,
        trustedHostPassed: true,
        expiryPassed: true,
        payloadApproved: true,
        rpcReached: true,
      });
    }
    return {
      ok: false,
      persisted: false,
      code: live.code,
      runId: resolvedRunId,
      message: sanitizeImportClientMessage(live.message),
    };
  }

  return {
    ok: true,
    persisted: true,
    message: sanitizeImportClientMessage(live.message),
    runId: resolvedRunId,
  };
}

/**
 * Live RPC body. Not a server action. Callers must already have passed a gate.
 * Uses the signed-in user session. The database gate remains inside the RPC.
 */
async function performMemberImportLive(
  selectedRowsJson: string,
  runId: string | null | undefined,
  mode: "global" | "auxiliary_test"
): Promise<RunMemberImportLiveResult> {
  const access = await getDashboardAccess();

  if (!access.canManageClub || !access.clubId) {
    return {
      ok: false,
      persisted: false,
      code: "forbidden",
      message: "You do not have permission to import members for this club.",
    };
  }

  const clubId = access.clubId;
  const isClientRetry =
    typeof runId === "string" && isValidImportRunId(runId.trim());
  const resolvedRunId: ImportRunId = isClientRetry
    ? (runId!.trim() as ImportRunId)
    : createImportRunId();

  if (typeof selectedRowsJson !== "string") {
    return {
      ok: false,
      persisted: false,
      code: "invalid_payload",
      message: "Invalid import payload.",
    };
  }

  if (selectedRowsJson.length > MAX_SELECTED_ROWS_JSON_CHARS) {
    return {
      ok: false,
      persisted: false,
      code: "invalid_payload",
      message: "Import payload is too large.",
    };
  }

  const envelope = parseManualResolutionEnvelope(selectedRowsJson);
  if (envelope.ok === false) {
    return {
      ok: false,
      persisted: false,
      code: "invalid_payload",
      message: envelope.message,
    };
  }

  const duplicateRowNumbers = findDuplicateImportRowNumbers(envelope.rows);
  if (duplicateRowNumbers.length > 0) {
    return {
      ok: false,
      persisted: false,
      code: "invalid_payload",
      message:
        "Import payload contains duplicate source row numbers; refuse live import.",
    };
  }

  // Always run roster preflight — a client-supplied UUID alone must not bypass
  // duplicate / validation checks. Idempotent replay is allowed only when every
  // blocked row is an EXACT_MATCH (expected after a prior successful commit)
  // and the caller supplied the prior runId.
  const loaded = await loadImportExistingMembers();
  if (loaded.ok === false) {
    return {
      ok: false,
      persisted: false,
      code: "preflight_failed",
      message: loaded.message,
    };
  }

  const resolved = prepareResolvedMemberPayload({
    rows: envelope.rows,
    decisions: envelope.decisions,
    existingMembers: loaded.members,
    recommendations: envelope.recommendations,
  });
  if (!resolved.assessment.admitPayload) {
    return {
      ok: false,
      persisted: false,
      code: "manual_resolution_rejected",
      message: resolved.assessment.publicMessage,
    };
  }

  const rows = resolved.rows;
  const { preflight, rows: recheckedRows } = prepareImportRowsForExecute(
    rows,
    loaded.members,
    { rosterComplete: true }
  );

  if (!preflight.ok) {
    return {
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      message: "Preflight blocked one or more rows; refusing live import.",
    };
  }

  const hardBlocks = preflight.blockedRows.filter((block) =>
    isHardPreflightBlockReason(block.reason)
  );
  if (hardBlocks.length > 0) {
    return {
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      message: "Preflight blocked one or more rows; refusing live import.",
    };
  }

  const nonReplayableBlocks = preflight.blockedRows.filter(
    (block) => !isPostImportCollisionBlockReason(block.reason)
  );
  if (nonReplayableBlocks.length > 0) {
    return {
      ok: false,
      persisted: false,
      code: "preflight_blocked",
      message: "Preflight blocked one or more rows; refusing live import.",
    };
  }

  let items: Array<{
    rowNumber: number;
    payload: ImportMemberPersistPayloadWithContact;
  }>;

  if (preflight.blockedRows.length > 0) {
    if (!isClientRetry) {
      const refusal = liveCollisionRefusal(preflight.blockedRows);
      return {
        ok: false,
        persisted: false,
        code: refusal.code,
        message: refusal.message,
      };
    }
    // Post-import collision classes (exact / soft duplicate / review / no
    // update-existing) after a prior commit: rebuild the fingerprint payload
    // set and let import_members_batch replay the stored result.
    items = planImportMemberLiveRetryItems({ clubId, rows });
  } else {
    const plan = persistImportMembersBatch({
      clubId,
      rows: recheckedRows,
      mode: "live",
    });

    items = plan.outcomes
      .filter((o) => o.payload != null)
      .map((o) => ({
        rowNumber: o.rowNumber,
        payload: o.payload!,
      }));
  }

  // User session — NOT getMembersAdminClient() / service_role.
  const sessionClient = createMembersAuthClient();
  const rpcClient: ImportMembersBatchRpcClient = {
    rpc: async (fn, args) => {
      const result = await sessionClient.rpc(
        fn as "import_members_batch",
        args as never
      );
      return {
        data: result.data,
        error: result.error
          ? { message: result.error.message, code: result.error.code }
          : null,
      };
    },
  };
  const live =
    mode === "auxiliary_test"
      ? await invokeAuxiliaryTestMemberImportRpc({
          clubId,
          items,
          runId: resolvedRunId,
          rpcClient,
        })
      : await executeMemberImportLiveRpc({
          clubId,
          items,
          runId: resolvedRunId,
          rpcClient,
        });

  if (!live.ok || !live.persisted) {
    return {
      ok: false,
      persisted: false,
      code: live.code,
      message: sanitizeImportClientMessage(live.message),
    };
  }

  return {
    ok: true,
    persisted: true,
    message: sanitizeImportClientMessage(live.message),
    runId: resolvedRunId,
  };
}

/**
 * Auxiliary test live import. Dry-run is unchanged.
 * Returns BLOCKED unless the deployment, owner, confirmation, and both write
 * gates all pass. A blocked request is never reported as a dry-run success.
 */
function currentTestLiveImportEnv() {
  return readTestLiveImportServerEnv(process.env);
}

/**
 * Calls import_members_batch only after the auxiliary identity and opt-in
 * are checked again. The global constant stays false. The database gate
 * stays inside the RPC. This function is not a server action.
 */
async function invokeAuxiliaryTestMemberImportRpc(params: {
  clubId: string;
  items: Array<{
    rowNumber: number;
    payload: ImportMemberPersistPayloadWithContact;
  }>;
  runId: string;
  rpcClient: ImportMembersBatchRpcClient;
}): Promise<ImportMembersBatchLiveResult> {
  if (!isTestOnlyApplicationGateEnabled(currentTestLiveImportEnv())) {
    return {
      ok: false,
      persisted: false,
      code: "writes_disabled",
      message:
        "BLOCKED: the application import write gate is disabled. Live RPC was not called.",
    };
  }

  if (params.items.length > IMPORT_MEMBERS_BATCH_MAX_ROWS) {
    return {
      ok: false,
      persisted: false,
      code: "row_cap_exceeded",
      message: `p_rows exceeds first-release cap of ${IMPORT_MEMBERS_BATCH_MAX_ROWS}.`,
    };
  }

  const args = buildImportMembersBatchRpcArgs({
    runId: params.runId,
    clubId: params.clubId,
    items: params.items,
  });
  const { data, error } = await params.rpcClient.rpc(
    IMPORT_MEMBERS_BATCH_RPC,
    args
  );
  return interpretImportMembersBatchRpcResult({ data, error });
}

export async function runMemberImportTestLive(
  selectedRowsJson: string,
  confirmation: string | null,
  runId?: string | null
): Promise<RunMemberImportLiveResult> {
  const access = await getDashboardAccess();
  const serverEnv = currentTestLiveImportEnv();
  const testGateEnabled = isTestOnlyApplicationGateEnabled(serverEnv);
  const decision = evaluateTestLiveImportRequest({
    testEnvironment: isAuxiliaryTestLiveImportContext(serverEnv),
    canManageClub: access.canManageClub,
    isOwner: Boolean(access.profile?.is_owner),
    role: access.role,
    applicationWritesEnabled: testGateEnabled,
    databaseWritesEnabled: testGateEnabled ? "enforced_by_rpc" : false,
    confirmation,
  });

  if (isBlockedTestLiveImport(decision)) {
    return {
      ok: false,
      persisted: false,
      code: "blocked",
      message: decision.message,
    };
  }

  const live = await performMemberImportLive(
    selectedRowsJson,
    runId,
    "auxiliary_test"
  );
  if (live.ok === false && live.code === "duplicate") {
    return live;
  }
  const finalized = blockTestLiveImportResult(live);
  if (isBlockedTestLiveImport(finalized)) {
    return {
      ok: false,
      persisted: false,
      code: "blocked",
      message: finalized.message,
    };
  }

  return live;
}
