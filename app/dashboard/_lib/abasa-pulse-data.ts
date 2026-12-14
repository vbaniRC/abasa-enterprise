import "server-only";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import {
  firstNameFromFullName,
  welcomeDisplayName,
} from "@/app/dashboard/_lib/dashboard-welcome";
import {
  getClubForUser,
  getClubOverviewMetrics,
} from "@/app/dashboard/data";

export type AbasaPulseData = {
  userId: string;
  firstName: string | null;
  activeMembers: number | null;
  todaysSessions: number | null;
  todayIso: string | null;
  /** false if no club / cannot manage / hard failure */
  available: boolean;
  error: string | null;
};

function unavailablePulse(input: {
  userId: string;
  firstName: string | null;
  error?: string | null;
}): AbasaPulseData {
  return {
    userId: input.userId,
    firstName: input.firstName,
    activeMembers: null,
    todaysSessions: null,
    todayIso: null,
    available: false,
    error: input.error ?? null,
  };
}

/**
 * Server-only Abasa Pulse payload for Manager Workspace.
 * Club scope comes from the authenticated profile (never client club_id).
 * Active Members / Today's Sessions reuse Dashboard 1.1's getClubOverviewMetrics
 * (club-local "today" / todayIso come from that helper — do not reimplement timezone here).
 */
export async function getAbasaPulseData(): Promise<AbasaPulseData> {
  const access = await getDashboardAccess();
  const firstName = firstNameFromFullName(
    welcomeDisplayName(access.profile?.full_name, access.user.user_metadata)
  );
  const userId = access.user.id;

  if (!access.canManageClub || !access.clubId) {
    return unavailablePulse({ userId, firstName });
  }

  let club;
  try {
    club = await getClubForUser(access.user.id);
  } catch (error) {
    return unavailablePulse({
      userId,
      firstName,
      error:
        error instanceof Error
          ? error.message
          : "Unable to load club for Abasa Pulse.",
    });
  }

  if (!club) {
    return unavailablePulse({ userId, firstName });
  }

  try {
    const metrics = await getClubOverviewMetrics(club.id);
    return {
      userId,
      firstName,
      activeMembers: metrics.activeMembers,
      todaysSessions: metrics.todaysSessions,
      todayIso: metrics.todayIso,
      available: true,
      error: null,
    };
  } catch (error) {
    // Club exists: keep available so the UI can show unavailable metrics.
    // Do not pretend zeros when the metrics query failed.
    return {
      userId,
      firstName,
      activeMembers: null,
      todaysSessions: null,
      todayIso: null,
      available: true,
      error:
        error instanceof Error
          ? error.message
          : "Unable to load Abasa Pulse metrics.",
    };
  }
}
