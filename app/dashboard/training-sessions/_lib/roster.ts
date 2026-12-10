/**
 * Pure roster eligibility + RPC result mapping helpers.
 * Run tests: npx --yes tsx app/dashboard/training-sessions/_lib/roster.test.ts
 */

export type RosterAssignment = {
  member_id: number;
  group_id: string;
};

export type RosterMemberSource = {
  id: number;
  club_id: string;
  active: boolean;
};

export type RosterSessionSource = {
  group_id: string;
  club_id: string;
};

export type PrepareRosterRpcPayload = {
  ok?: boolean;
  code?: string;
  message?: string;
  roster_count?: number;
  prepared_at?: string;
};

export type PrepareRosterMappedResult = {
  ok: boolean;
  message: string;
  rosterCount?: number;
  preparedAt?: string;
};

/**
 * Mirrors the SQL eligibility rules used by prepare_training_session_roster:
 * same group, same club, active only, deduplicated, stable ascending order.
 */
export function selectEligibleRosterMemberIds(
  assignments: RosterAssignment[],
  members: RosterMemberSource[],
  session: RosterSessionSource
): number[] {
  const memberById = new Map(members.map((member) => [member.id, member]));
  const ids = new Set<number>();

  for (const assignment of assignments) {
    if (assignment.group_id !== session.group_id) {
      continue;
    }

    const member = memberById.get(assignment.member_id);
    if (!member) {
      continue;
    }

    if (member.club_id !== session.club_id) {
      continue;
    }

    if (!member.active) {
      continue;
    }

    ids.add(member.id);
  }

  return Array.from(ids).sort((a, b) => a - b);
}

export function mapPrepareRosterRpcResult(options: {
  data: PrepareRosterRpcPayload | null;
  error: { message?: string; code?: string; hint?: string } | null;
}): PrepareRosterMappedResult {
  const { data, error } = options;

  if (error) {
    const blob = `${error.message ?? ""} ${error.hint ?? ""} ${error.code ?? ""}`.toLowerCase();

    if (blob.includes("already_prepared")) {
      return {
        ok: false,
        message: "This training session roster has already been prepared.",
      };
    }

    if (blob.includes("cancelled")) {
      return {
        ok: false,
        message: "A roster cannot be prepared for a cancelled training session.",
      };
    }

    return {
      ok: false,
      message: "Unable to prepare the training session roster.",
    };
  }

  if (!data || typeof data !== "object") {
    return {
      ok: false,
      message: "Unable to prepare the training session roster.",
    };
  }

  if (data.ok === true) {
    const rosterCount =
      typeof data.roster_count === "number" ? data.roster_count : 0;
    const preparedAt =
      typeof data.prepared_at === "string" ? data.prepared_at : undefined;

    return {
      ok: true,
      message: "Training session roster prepared.",
      rosterCount,
      preparedAt,
    };
  }

  if (typeof data.message === "string" && data.message.trim()) {
    return { ok: false, message: data.message };
  }

  switch (data.code) {
    case "already_prepared":
      return {
        ok: false,
        message: "This training session roster has already been prepared.",
      };
    case "cancelled":
      return {
        ok: false,
        message: "A roster cannot be prepared for a cancelled training session.",
      };
    case "forbidden":
      return {
        ok: false,
        message: "You do not have permission to prepare training session rosters.",
      };
    case "not_found":
    case "invalid_session":
      return { ok: false, message: "Training session not found." };
    case "unauthenticated":
      return { ok: false, message: "Authentication required." };
    case "no_club":
      return { ok: false, message: "Club not found." };
    default:
      return {
        ok: false,
        message: "Unable to prepare the training session roster.",
      };
  }
}

export function formatRosterCountLabel(count: number) {
  return `Roster: ${count} athletes`;
}
