/**
 * Server-controlled Members Safe Reset write gate.
 * Only the exact string "true" enables writes. Missing, empty, and every
 * other value stay disabled. This is not a NEXT_PUBLIC variable.
 */

export const MEMBERS_SAFE_RESET_WRITES_ENV = "MEMBERS_SAFE_RESET_WRITES_ENABLED";

export const MEMBERS_SAFE_RESET_CONFIRMATION = "RESET CLUB MEMBERS";

export const MEMBERS_SAFE_RESET_PREPARED_MESSAGE =
  "Safe Reset is prepared and is not available until writes are explicitly enabled.";

export const MEMBERS_SAFE_RESET_SCHEMA_MESSAGE =
  "Safe Reset is blocked because the reviewed database function is not available.";

export function readMembersSafeResetWritesEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env[MEMBERS_SAFE_RESET_WRITES_ENV] === "true";
}
