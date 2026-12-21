/**
 * Members Import 1.9 ordinary authorization.
 *
 * A club manager imports into the club on the authenticated profile.
 * There is no Vercel window, no persistent grant, and no member allowlist.
 * The database emergency stop remains the incident control.
 */

export const MANAGER_LIVE_CONFIRMATION = "CONFIRM LIVE IMPORT";

export const STALE_IMPORT_PLAN_MESSAGE =
  "Review this import again before running it. Live RPC was not called.";

/**
 * The live request must carry the fingerprint from the dry-run of this same
 * plan. A missing or different fingerprint invalidates the plan.
 */
export function reviewedPlanMatches(input: {
  version: number | null;
  fingerprint: string | null;
  confirmationFingerprint: string | null;
}): boolean {
  return (
    input.version === 2 &&
    typeof input.fingerprint === "string" &&
    input.fingerprint.length === 64 &&
    input.confirmationFingerprint === input.fingerprint
  );
}

const PLAN_FIELDS = [
  "version",
  "mapping",
  "corrections",
  "rows",
  "decisions",
  "recommendations",
] as const;

/**
 * LIVE may run only the payload that was dry-run, plus the fingerprint that
 * dry-run returned. Any other change invalidates the plan.
 */
export function livePlanMatchesReviewedPlan(input: {
  reviewedJson: string;
  liveJson: string;
  fingerprint: string;
}): boolean {
  let reviewed: unknown;
  let live: unknown;
  try {
    reviewed = JSON.parse(input.reviewedJson);
    live = JSON.parse(input.liveJson);
  } catch {
    return false;
  }
  if (!isRecord(reviewed) || !isRecord(live)) return false;
  if (reviewed.confirmationFingerprint != null) return false;
  if (live.confirmationFingerprint !== input.fingerprint) return false;
  return PLAN_FIELDS.every(
    (field) => JSON.stringify(reviewed[field]) === JSON.stringify(live[field])
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
