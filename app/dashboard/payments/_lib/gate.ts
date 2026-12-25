/**
 * Server-controlled Membership Payments write gate.
 * Only the exact string "true" enables writes. Missing, empty, and every
 * other value stay disabled. This is not a NEXT_PUBLIC variable.
 */

export const MEMBERSHIP_PAYMENTS_WRITES_ENV =
  "MEMBERSHIP_PAYMENTS_WRITES_ENABLED";

export const MEMBERSHIP_PAYMENTS_PREPARED_MESSAGE =
  "Membership Payments is prepared and is not available for writes until they are explicitly enabled.";

export const MEMBERSHIP_PAYMENTS_SCHEMA_MESSAGE =
  "Membership Payments is blocked because the reviewed database schema is not available.";

export function readMembershipPaymentsWritesEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env[MEMBERSHIP_PAYMENTS_WRITES_ENV] === "true";
}
