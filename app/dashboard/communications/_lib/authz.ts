import "server-only";

import { requireClubManager } from "@/app/dashboard/_lib/authz";

/**
 * Communications E1 manager gate. Club identity stays session-derived.
 * OWNER, ADMINISTRATOR, and OWNER + COACH pass through requireClubManager.
 */
export async function requireCommunicationsManager() {
  return requireClubManager();
}
