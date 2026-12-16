/**
 * Server-controlled coach-management write gate.
 * Only the exact string "true" enables writes. Missing, empty, and every
 * other value stay disabled. This is not a NEXT_PUBLIC variable and is never
 * read from the browser.
 */

export const COACH_MANAGEMENT_WRITES_ENV = "COACH_MANAGEMENT_WRITES_ENABLED";

export const COACH_MANAGEMENT_PREPARED_MESSAGE =
  "Coach management is being prepared and is not yet available.";

export type CoachMutationBlock =
  | "unauthenticated"
  | "unauthorised"
  | "club"
  | "writes_disabled"
  | "schema"
  | "rls";

export function readCoachManagementWritesEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env[COACH_MANAGEMENT_WRITES_ENV] === "true";
}

export function decideCoachMutation(input: {
  authenticated: boolean;
  authorised: boolean;
  clubId: string | null;
  writesEnabled: boolean;
  columnsReady: boolean;
  rlsVerified: boolean;
}): { ok: true } | { ok: false; block: CoachMutationBlock } {
  if (!input.authenticated) {
    return { ok: false, block: "unauthenticated" };
  }

  if (!input.authorised) {
    return { ok: false, block: "unauthorised" };
  }

  if (!input.clubId) {
    return { ok: false, block: "club" };
  }

  if (!input.writesEnabled) {
    return { ok: false, block: "writes_disabled" };
  }

  if (!input.columnsReady) {
    return { ok: false, block: "schema" };
  }

  if (!input.rlsVerified) {
    return { ok: false, block: "rls" };
  }

  return { ok: true };
}

export function coachMutationMessage(block: CoachMutationBlock): string {
  if (block === "club") {
    return "Club not found.";
  }

  if (block === "unauthorised" || block === "unauthenticated") {
    return "You do not have access to coach management.";
  }

  return COACH_MANAGEMENT_PREPARED_MESSAGE;
}
