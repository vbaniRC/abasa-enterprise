/**
 * Server-controlled parent-management write gate.
 * Only the exact string "true" enables writes. Missing, empty, and every
 * other value stay disabled. This is not a NEXT_PUBLIC variable and is never
 * read from the browser.
 */

export const PARENT_MANAGEMENT_WRITES_ENV = "PARENT_MANAGEMENT_WRITES_ENABLED";

export const PARENT_MANAGEMENT_PREPARED_MESSAGE =
  "Parent management is being prepared and is not yet available.";

export const PARENT_CREATION_UNAVAILABLE_MESSAGE =
  "Parent creation is temporarily unavailable.";

export const CREATE_AND_LINK_BLOCKED_MESSAGE =
  "Saving a new parent needs a reviewed database function that is not applied. Nothing was saved.";

export type ParentMutationBlock =
  | "unauthenticated"
  | "unauthorised"
  | "club"
  | "writes_disabled"
  | "schema"
  | "create_not_atomic";

export function readParentManagementWritesEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env[PARENT_MANAGEMENT_WRITES_ENV] === "true";
}

export function decideParentMutation(input: {
  authenticated: boolean;
  authorised: boolean;
  clubId: string | null;
  writesEnabled: boolean;
  schemaReady: boolean;
}): { ok: true } | { ok: false; block: ParentMutationBlock } {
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

  if (!input.schemaReady) {
    return { ok: false, block: "schema" };
  }

  return { ok: true };
}

/**
 * Create-and-link stays closed in this milestone. Two independent writes can
 * leave an orphan parent contact, and the transactional function is only a
 * reviewed draft. A client cannot open this path.
 */
export function decideCreateAndLink(input?: { rpcReady?: boolean }):
  | { ok: true }
  | { ok: false; block: "create_not_atomic" } {
  if (input?.rpcReady) {
    return { ok: true };
  }

  return { ok: false, block: "create_not_atomic" };
}

export function parentMutationMessage(block: ParentMutationBlock): string {
  if (block === "club") {
    return "Club not found.";
  }

  if (block === "unauthorised" || block === "unauthenticated") {
    return "You do not have access to parent management.";
  }

  if (block === "create_not_atomic") {
    return CREATE_AND_LINK_BLOCKED_MESSAGE;
  }

  return PARENT_MANAGEMENT_PREPARED_MESSAGE;
}
