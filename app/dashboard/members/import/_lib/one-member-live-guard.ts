/**
 * Temporary one-member live guard.
 *
 * The approved identity is compared only when PostgreSQL reports that the
 * guard row is enabled. A disabled or missing row leaves the general club
 * path unchanged, so this is not a permanent production exception.
 * The database enforces the same identity, the 20-minute expiry, and
 * single-use consumption. This module only decides whether the server
 * action may call the import RPC.
 */

import type { ImportMemberPersistPayload } from "./types";

export const ONE_MEMBER_LIVE_CLUB_ID = "8d68c250-ee1d-4f72-b2f1-474078e4a177";

export const APPROVED_ONE_MEMBER = {
  first_name: "Maja",
  last_name: "Testaura",
  external_code: "AURA-LIVE-001",
  date_of_birth: "2014-06-01",
} as const;

export const ONE_MEMBER_REJECTED_MESSAGE =
  "This live import is not authorized. No members were inserted.";

export const ONE_MEMBER_CONSUMED_MESSAGE =
  "This import authorization has already been used. No members were inserted.";

export const ONE_MEMBER_INACTIVE_MESSAGE =
  "Member import authorization is not active. No members were inserted.";

export const ONE_MEMBER_EXPIRED_MESSAGE =
  "Member import authorization has expired. No members were inserted.";

export type OneMemberGuardState =
  | "inactive"
  | "active"
  | "expired"
  | "consumed"
  | "wrong_club"
  | "unavailable";

export type OneMemberGuardView = {
  state: OneMemberGuardState;
  consumedRunId: string | null;
};

export type OneMemberLiveDecision =
  | { allow: true }
  | { allow: false; code: "authorization_inactive" | "authorization_expired"; message: string };

function blank(value: string | null | undefined): boolean {
  return value == null || value.trim() === "";
}

export function isApprovedOneMemberPayload(
  items: ReadonlyArray<{ payload: ImportMemberPersistPayload }>,
  clubId: string
): boolean {
  if (clubId !== ONE_MEMBER_LIVE_CLUB_ID || items.length !== 1) return false;
  const payload = items[0]?.payload;
  if (!payload) return false;
  if (payload.club_id !== clubId) return false;
  return (
    payload.first_name === APPROVED_ONE_MEMBER.first_name &&
    payload.last_name === APPROVED_ONE_MEMBER.last_name &&
    payload.external_code === APPROVED_ONE_MEMBER.external_code &&
    payload.date_of_birth === APPROVED_ONE_MEMBER.date_of_birth &&
    payload.active === true &&
    payload.email_disposition === "none" &&
    blank(payload.email) &&
    blank(payload.family_contact_email) &&
    blank(payload.phone) &&
    blank(payload.oib) &&
    blank(payload.gender) &&
    blank(payload.address)
  );
}

export function parseOneMemberGuardStatus(
  data: unknown,
  failed: boolean
): OneMemberGuardView {
  if (failed || data == null || typeof data !== "object" || Array.isArray(data)) {
    return { state: "unavailable", consumedRunId: null };
  }
  const row = data as { state?: unknown; consumed_run_id?: unknown };
  const state = row.state;
  const consumedRunId =
    typeof row.consumed_run_id === "string" && row.consumed_run_id.trim() !== ""
      ? row.consumed_run_id
      : null;
  if (
    state === "inactive" ||
    state === "active" ||
    state === "expired" ||
    state === "consumed" ||
    state === "wrong_club"
  ) {
    return { state, consumedRunId };
  }
  return { state: "unavailable", consumedRunId: null };
}

/**
 * `inactive` does not apply the Maja check. Every other state fails closed
 * unless this is an idempotent replay of the consumed run.
 */
export function decideOneMemberLiveRpc(input: {
  status: OneMemberGuardView;
  items: ReadonlyArray<{ payload: ImportMemberPersistPayload }>;
  clubId: string;
  runId: string;
}): OneMemberLiveDecision {
  if (input.status.state === "inactive") return { allow: true };

  const exact = isApprovedOneMemberPayload(input.items, input.clubId);
  const replay =
    exact &&
    input.status.consumedRunId != null &&
    input.status.consumedRunId === input.runId;

  if (input.status.state === "consumed" || input.status.state === "expired") {
    if (replay) return { allow: true };
    if (input.status.state === "expired") {
      return {
        allow: false,
        code: "authorization_expired",
        message: ONE_MEMBER_EXPIRED_MESSAGE,
      };
    }
    return {
      allow: false,
      code: "authorization_inactive",
      message: ONE_MEMBER_CONSUMED_MESSAGE,
    };
  }

  if (input.status.state === "active" && exact) return { allow: true };

  return {
    allow: false,
    code: "authorization_inactive",
    message:
      input.status.state === "unavailable" || input.status.state === "wrong_club"
        ? ONE_MEMBER_INACTIVE_MESSAGE
        : ONE_MEMBER_REJECTED_MESSAGE,
  };
}
