/**
 * Members Import 1.7 — client-safe error text.
 *
 * Raw PostgreSQL diagnostics (SQLERRM, constraint names, rejected tokens)
 * must not reach the wizard, a server-action result, or an Excel report.
 * Stable RPC codes and the messages this module emits are safe to show.
 */

const UNSAFE_DATABASE_TEXT =
  /duplicate key|invalid input syntax|violates\s|sqlerrm|syntax error|relation "|constraint "|column "/i;

export const IMPORT_CLIENT_FAILURE_MESSAGE =
  "The import could not be completed. No members were inserted.";

export const IMPORT_TEMPORARILY_UNAVAILABLE_MESSAGE =
  "Import is temporarily unavailable. Please try again later or contact your club administrator.";

export const IMPORT_SAVED_MESSAGE = "The members in this plan were saved.";

export const IMPORT_AUTHORIZATION_EXPIRED_MESSAGE =
  "Member import authorization has expired. No members were inserted.";

export function sanitizeImportClientMessage(
  message: string | null | undefined
): string {
  const text = (message ?? "").trim();
  if (text.length === 0) {
    return "";
  }
  if (UNSAFE_DATABASE_TEXT.test(text)) {
    return IMPORT_CLIENT_FAILURE_MESSAGE;
  }
  return text;
}

/**
 * Drop fields that can carry SQLSTATE or SQLERRM. Does not invent a new
 * diagnostic field.
 */
export function stripUnsafeImportRpcFields(data: unknown): unknown {
  if (data == null || typeof data !== "object" || Array.isArray(data)) {
    return data;
  }
  const source = data as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === "detail" || key === "error_code") {
      continue;
    }
    if (key === "message" && typeof value === "string") {
      copy[key] = sanitizeImportClientMessage(value);
      continue;
    }
    copy[key] = value;
  }
  return copy;
}
