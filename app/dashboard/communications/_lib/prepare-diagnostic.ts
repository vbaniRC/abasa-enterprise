const SQLSTATE = /^[0-9A-Z]{5}$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TABLE_OPERATIONS: Record<string, string> = {
  communication_drafts: "lock_draft",
  communication_campaigns: "write_campaign",
  communication_recipients: "write_recipient",
  communication_messages: "read_message",
  communication_suppressions: "read_suppression",
  communication_preferences: "read_preference",
  members: "read_member",
  parents: "read_parent",
  coaches: "read_coach",
  groups: "read_group",
  programs: "read_program",
  members_groups: "read_member_group",
  members_parents: "read_member_parent",
};

const FUNCTION_OPERATIONS = new Set([
  "require_communication_manager",
  "communication_selection_is_safe",
  "communication_selection_ids_bigint",
  "communication_selection_ids_uuid",
  "communication_classify_email",
  "normalize_communication_email",
  "is_valid_communication_email",
  "communication_campaign_is_locked",
  "communication_assert_same_club",
  "prepare_communication_campaign",
]);

const RESULT_CODES = new Set([
  "not_found",
  "invalid_subject",
  "invalid_selection",
  "cross_club",
  "forbidden",
  "unauthenticated",
  "no_club",
  "recipients_locked",
  "save_failed",
  "schema_e3",
]);

export type PrepareDiagnostic = {
  event: "communications_prepare_failed" | "communications_prepare_rejected";
  correlationId: string;
  rpc: "prepare_communication_campaign";
  draftId: string | null;
  sqlstate: string | null;
  operation: string;
  resultCode: string | null;
};

export function safeSqlState(value: unknown): string | null {
  return typeof value === "string" && SQLSTATE.test(value) ? value : null;
}

export function safeDraftId(value: unknown): string | null {
  return typeof value === "string" && UUID.test(value) ? value : null;
}

export function classifyPrepareFailure(message: unknown): string {
  if (typeof message !== "string" || message.length === 0) return "rpc_error";

  const table = message.match(/permission denied for table ([a-z_]+)/i);
  if (table && TABLE_OPERATIONS[table[1]]) return TABLE_OPERATIONS[table[1]];

  const fn = message.match(/permission denied for function ([a-z_]+)/i);
  if (fn && FUNCTION_OPERATIONS.has(fn[1])) return `execute_${fn[1]}`;

  if (/permission denied for schema private/i.test(message)) {
    return "use_private_schema";
  }
  if (/permission denied to create temporary tables/i.test(message)) {
    return "create_temp_candidates";
  }
  if (message === "cross_club_reference") return "recipient_club_check";
  if (message === "recipients_locked") return "recipient_lock_check";
  if (message === "cross_campaign_reference") return "recipient_campaign_check";
  if (/duplicate key value|unique constraint/i.test(message)) {
    return "unique_constraint";
  }
  if (/violates check constraint/i.test(message)) return "check_constraint";
  if (/null value in column/i.test(message)) return "not_null_constraint";
  if (/schema cache/i.test(message)) return "schema_cache";
  return "rpc_error";
}

export function safeResultCode(value: unknown): string {
  return typeof value === "string" && RESULT_CODES.has(value) ? value : "unmapped";
}

export function buildPrepareRpcDiagnostic(input: {
  correlationId: string;
  draftId: string;
  sqlstate: unknown;
  message: unknown;
}): PrepareDiagnostic {
  return {
    event: "communications_prepare_failed",
    correlationId: input.correlationId,
    rpc: "prepare_communication_campaign",
    draftId: safeDraftId(input.draftId),
    sqlstate: safeSqlState(input.sqlstate),
    operation: classifyPrepareFailure(input.message),
    resultCode: null,
  };
}

export function buildPrepareResultDiagnostic(input: {
  correlationId: string;
  draftId: string;
  code: unknown;
}): PrepareDiagnostic {
  return {
    event: "communications_prepare_rejected",
    correlationId: input.correlationId,
    rpc: "prepare_communication_campaign",
    draftId: safeDraftId(input.draftId),
    sqlstate: null,
    operation: "rpc_result",
    resultCode: safeResultCode(input.code),
  };
}

export function buildPrepareThrowDiagnostic(input: {
  correlationId: string;
  draftId: string;
}): PrepareDiagnostic {
  return {
    event: "communications_prepare_failed",
    correlationId: input.correlationId,
    rpc: "prepare_communication_campaign",
    draftId: safeDraftId(input.draftId),
    sqlstate: null,
    operation: "server_action",
    resultCode: null,
  };
}

export function serializePrepareDiagnostic(diagnostic: PrepareDiagnostic): string {
  return JSON.stringify(diagnostic);
}
