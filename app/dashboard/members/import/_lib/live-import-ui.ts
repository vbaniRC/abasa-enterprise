/**
 * Wizard-side interpretation of the existing live import action.
 * This module does not call the RPC and cannot enable a write gate.
 */

import {
  IMPORT_TEMPORARILY_UNAVAILABLE_MESSAGE,
  sanitizeImportClientMessage,
} from "./import-error-text";

export type LiveImportOutcomeKind =
  | "persisted"
  | "rejected"
  | "closed_gate"
  | "duplicate"
  | "failed"
  | "unknown";

export type LiveImportPresentation = {
  kind: LiveImportOutcomeKind;
  message: string;
  runId: string | null;
  importedCount?: number | null;
};

const DUPLICATE_TEXT =
  /exact match|already exists|unique_violation|email_case_collision|possible duplicate|\bduplicate member\b/i;

const AMBIGUOUS_CODE = /^(in_progress|timeout|ambiguous|unknown)$/i;

export function createLiveRunId(): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.randomUUID !== "function") {
    throw new Error("A random UUID is required before a live import can start.");
  }
  return cryptoApi.randomUUID();
}

export function decideLiveSubmit(input: {
  writesEnabled: boolean;
  inFlight: boolean;
  runId: string | null;
  createRunId?: () => string;
}):
  | { action: "closed_gate" }
  | { action: "ignore" }
  | { action: "submit"; runId: string } {
  if (!input.writesEnabled) return { action: "closed_gate" };
  if (input.inFlight) return { action: "ignore" };
  const runId = input.runId ?? (input.createRunId ?? createLiveRunId)();
  return { action: "submit", runId };
}

function readRunId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const runId = (value as { runId?: unknown }).runId;
  return typeof runId === "string" && runId.trim().length > 0
    ? runId.trim()
    : null;
}

function safeMessage(message: unknown, fallback: string): string {
  const text = typeof message === "string" ? sanitizeImportClientMessage(message) : "";
  return text || fallback;
}

/**
 * A persisted success requires ok, persisted, and a run id from the server.
 * Every other shape stays off the success screen.
 */
export function interpretLiveImportResponse(
  response: unknown,
  fallbackRunId: string | null = null
): LiveImportPresentation {
  const runId = readRunId(response) ?? fallbackRunId;
  if (!response || typeof response !== "object") {
    return {
      kind: "unknown",
      message:
        "The import outcome is unknown. Submit again only with the same import run.",
      runId,
    };
  }

  const value = response as {
    ok?: unknown;
    persisted?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const code = typeof value.code === "string" ? value.code.trim() : "";
  const rawMessage = typeof value.message === "string" ? value.message : "";
  const importedCount =
    typeof (value as { importedCount?: unknown }).importedCount === "number"
      ? (value as { importedCount: number }).importedCount
      : null;

  if (code === "database_emergency_stop" || code === "legacy_gate_blocked") {
    return {
      kind: "closed_gate",
      message: IMPORT_TEMPORARILY_UNAVAILABLE_MESSAGE,
      runId,
      importedCount,
    };
  }

  if (value.ok === true && value.persisted === true && AMBIGUOUS_CODE.test(code)) {
    return {
      kind: "unknown",
      message:
        "The server did not confirm a finished import. Submit again only with the same import run.",
      runId,
    };
  }

  if (value.ok === true && value.persisted === true) {
    if (!runId) {
      return {
        kind: "unknown",
        message:
          "The server did not return an import run id, so this result is unknown.",
        runId: null,
      };
    }
    return {
      kind: "persisted",
      message: safeMessage(
        rawMessage,
        "The server confirmed this import was saved."
      ),
      runId,
      importedCount,
    };
  }

  if (value.ok !== false && value.ok !== true) {
    return {
      kind: "unknown",
      message:
        "The import outcome is unknown. Submit again only with the same import run.",
      runId,
    };
  }

  if (
    code === "writes_disabled" ||
    /IMPORT_PRODUCTION_WRITES_ENABLED=false|database import write gate/i.test(
      rawMessage
    )
  ) {
    return {
      kind: "closed_gate",
      message: IMPORT_TEMPORARILY_UNAVAILABLE_MESSAGE,
      runId,
      importedCount,
    };
  }

  if (
    code === "authorization_expired" ||
    code === "authorization_inactive" ||
    code === "one_member_rejected" ||
    code === "one_member_expired" ||
    code === "one_member_consumed" ||
    code === "one_member_wrong_club"
  ) {
    return {
      kind: "closed_gate",
      message: safeMessage(
        rawMessage,
        "Live import is unavailable while the write gate is closed."
      ),
      runId,
    };
  }

  if (code === "forbidden" || /club owner authorization|do not have permission/i.test(rawMessage)) {
    return {
      kind: "rejected",
      message: safeMessage(
        rawMessage,
        "You do not have permission to import members for this club."
      ),
      runId,
    };
  }

  if (code === "duplicate" || DUPLICATE_TEXT.test(`${code} ${rawMessage}`)) {
    return {
      kind: "duplicate",
      message:
        "An existing member matched this row. It was not imported again.",
      runId,
    };
  }

  if (value.ok === false) {
    return {
      kind: "failed",
      message: safeMessage(
        rawMessage,
        "The import failed. No success is recorded for this attempt."
      ),
      runId,
    };
  }

  return {
    kind: "unknown",
    message:
      "The server did not confirm persistence. This result is not a success.",
    runId,
  };
}
