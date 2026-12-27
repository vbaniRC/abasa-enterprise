import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import {
  allowsClubManagerAccess,
  isClubManagerProfile,
} from "@/app/dashboard/_lib/authz-shared";
import {
  getMembersAdminClient,
  requireMembersUser,
} from "@/app/dashboard/members/_lib/server";

export {
  MANAGER_ROLES,
  allowsClubManagerAccess,
  isClubManagerProfile,
  isClubOwnerProfile,
  navKeysForAccess,
  type ManagerRole,
  type NavLinkKey,
} from "@/app/dashboard/_lib/authz-shared";

export type DashboardProfile = {
  id: string;
  role: string;
  is_owner: boolean;
  club_id: string | null;
  full_name: string | null;
  email: string | null;
  coach_access: boolean;
};

export type DashboardAccess = {
  user: User;
  profile: DashboardProfile | null;
  clubId: string | null;
  canManageClub: boolean;
  role: string | null;
  coachAccess: boolean;
};

export const getDashboardAccess = cache(async (): Promise<DashboardAccess> => {
  const user = await requireMembersUser();
  const supabase = getMembersAdminClient();
  const withCoachAccess = await supabase
    .from("profiles")
    .select("id, role, is_owner, club_id, full_name, email, coach_access")
    .eq("id", user.id)
    .maybeSingle();

  const fallback =
    withCoachAccess.error &&
    /coach_access/i.test(withCoachAccess.error.message)
      ? await supabase
          .from("profiles")
          .select("id, role, is_owner, club_id, full_name, email")
          .eq("id", user.id)
          .maybeSingle()
      : withCoachAccess;

  if (fallback.error) {
    throw new Error("Unable to verify dashboard permissions.");
  }

  const profile = fallback.data as
    | {
        id: string;
        role: string;
        is_owner: boolean | null;
        club_id: string | null;
        full_name: string | null;
        email: string | null;
        coach_access?: boolean | null;
      }
    | null;
  const coachAccess = Boolean(
    profile &&
      (typeof profile.coach_access === "boolean"
        ? profile.coach_access
        : profile.role === "coach")
  );

  const normalized = profile
    ? {
        id: profile.id,
        role: profile.role,
        is_owner: Boolean(profile.is_owner),
        club_id: profile.club_id ?? null,
        full_name: profile.full_name ?? null,
        email: profile.email ?? null,
        coach_access: coachAccess,
      }
    : null;

  return {
    user,
    profile: normalized,
    clubId: normalized?.club_id ?? null,
    canManageClub: normalized ? isClubManagerProfile(normalized) : false,
    role: normalized?.role ?? null,
    coachAccess: Boolean(normalized?.coach_access),
  };
});

/**
 * Manager role gate only. Missing club_id must NOT redirect — dashboard home
 * renders EmptyClubDashboard, and module loaders already handle null clubId.
 * Requiring club_id here caused a redirect loop with /dashboard/access.
 */
export async function requireClubManager(options?: {
  /** Where non-managers are sent. Defaults to the safe access page. */
  redirectTo?: string;
}): Promise<DashboardAccess & { profile: DashboardProfile }> {
  const access = await getDashboardAccess();
  const redirectTo = options?.redirectTo ?? "/dashboard/access";

  if (!allowsClubManagerAccess(access)) {
    redirect(redirectTo);
  }

  return {
    ...access,
    profile: access.profile,
  };
}
