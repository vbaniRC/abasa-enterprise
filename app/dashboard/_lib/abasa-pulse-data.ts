import "server-only";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import {
  firstNameFromFullName,
  welcomeDisplayName,
} from "@/app/dashboard/_lib/dashboard-welcome";
import { getClubOverviewMetrics } from "@/app/dashboard/data";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";

export type AbasaPulseNotification = {
  id: string;
  title: string;
  message: string;
  createdAt: string;
};

export type AbasaPulseData = {
  userId: string;
  firstName: string | null;
  activeMembers: number | null;
  todaysSessions: number | null;
  todayIso: string | null;
  notifications: AbasaPulseNotification[];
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
    notifications: [],
    available: false,
    error: input.error ?? null,
  };
}

/**
 * Read recent club notifications through the signed-in manager session.
 * RLS stays in force: no service role, no client club id, no writes.
 */
async function loadPulseNotifications(): Promise<AbasaPulseNotification[]> {
  const supabase = getMembersAuthClient();
  // @supabase/ssr 0.3 table generics collapse selected rows to never with the
  // current Database typings, same as the members RPC casts.
  const { data, error } = await supabase
    .from("notifications")
    .select("id, title, message, created_at")
    .order("created_at", { ascending: false })
    .limit(12);

  if (error || !data) {
    return [];
  }

  const rows = data as Array<{
    id: string;
    title: string;
    message: string;
    created_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    message: row.message,
    createdAt: row.created_at,
  }));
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

  let notifications: AbasaPulseNotification[] = [];
  try {
    notifications = await loadPulseNotifications();
  } catch {
    // A notification read failure must not hide Pulse or invent messages.
    notifications = [];
  }

  try {
    const metrics = await getClubOverviewMetrics(access.clubId);
    return {
      userId,
      firstName,
      activeMembers: metrics.activeMembers,
      todaysSessions: metrics.todaysSessions,
      todayIso: metrics.todayIso,
      notifications,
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
      notifications,
      available: true,
      error:
        error instanceof Error
          ? error.message
          : "Unable to load Abasa Pulse metrics.",
    };
  }
}
