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

const EXCEPTION_FUNCTIONS = new Set([
  "public.prepare_communication_campaign",
  "private.require_communication_manager",
  "private.can_manage_club",
  "private.current_profile_club_id",
  "private.current_profile_role",
  "private.current_profile_is_owner",
  "private.communication_selection_is_safe",
  "private.communication_selection_ids_bigint",
  "private.communication_selection_ids_uuid",
  "private.communication_classify_email",
  "private.normalize_communication_email",
  "private.is_valid_communication_email",
  "private.communication_campaign_is_locked",
  "private.communication_assert_same_club",
  "private.enforce_communication_campaign_club",
  "private.enforce_communication_recipient_club",
  "private.enforce_communication_recipient_mutable",
  "private.sanitize_prepare_exception_frames",
]);

const EXCEPTION_AT = new Set([
  "SQL statement",
  "assignment",
  "RETURN",
  "PERFORM",
  "RAISE",
  "FOR over SELECT rows",
  "OPEN",
  "FETCH",
  "MOVE",
  "CLOSE",
  "EXECUTE",
  "GET DIAGNOSTICS",
  "statement",
]);

const EXCEPTION_TABLES = new Set([
  "communication_drafts",
  "communication_campaigns",
  "communication_recipients",
  "communication_messages",
  "communication_preferences",
  "communication_suppressions",
  "members",
  "parents",
  "coaches",
  "groups",
  "programs",
  "members_groups",
  "members_parents",
  "profiles",
]);

const CONSTRAINT_NAME = /^[a-z0-9_]+$/;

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

export type PrepareExceptionFrame = {
  function: string;
  line: number;
  at: string;
};

export type PrepareDiagnostic = {
  event: "communications_prepare_failed" | "communications_prepare_rejected";
  correlationId: string;
  rpc: "prepare_communication_campaign";
  draftId: string | null;
  sqlstate: string | null;
  operation: string;
  resultCode: string | null;
  frames?: PrepareExceptionFrame[];
  tableName?: string | null;
  constraintName?: string | null;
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

export function safeExceptionFrames(value: unknown): PrepareExceptionFrame[] {
  if (!Array.isArray(value)) return [];
  const frames: PrepareExceptionFrame[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const frame = item as Record<string, unknown>;
    const fn = typeof frame.function === "string" ? frame.function : "";
    const line = typeof frame.line === "number" ? frame.line : Number.NaN;
    const at = typeof frame.at === "string" ? frame.at : "";
    if (!EXCEPTION_FUNCTIONS.has(fn)) continue;
    if (!Number.isInteger(line) || line < 1 || line > 10000) continue;
    frames.push({
      function: fn,
      line,
      at: EXCEPTION_AT.has(at) ? at : "statement",
    });
  }
  return frames;
}

export function safeExceptionTable(value: unknown): string | null {
  return typeof value === "string" && EXCEPTION_TABLES.has(value) ? value : null;
}

export function safeConstraintName(value: unknown): string | null {
  return typeof value === "string" && CONSTRAINT_NAME.test(value) ? value : null;
}

export function buildPrepareExceptionDiagnostic(input: {
  correlationId: string;
  draftId: string;
  diagnostic: unknown;
}): PrepareDiagnostic {
  const diagnostic =
    input.diagnostic && typeof input.diagnostic === "object"
      ? (input.diagnostic as Record<string, unknown>)
      : {};
  return {
    event: "communications_prepare_failed",
    correlationId: input.correlationId,
    rpc: "prepare_communication_campaign",
    draftId: safeDraftId(input.draftId),
    sqlstate: safeSqlState(diagnostic.sqlstate),
    operation: "rpc_exception",
    resultCode: "save_failed",
    frames: safeExceptionFrames(diagnostic.frames),
    tableName: safeExceptionTable(diagnostic.table_name),
    constraintName: safeConstraintName(diagnostic.constraint_name),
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
