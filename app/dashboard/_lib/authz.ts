import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import { isClubManagerProfile } from "@/app/dashboard/_lib/authz-shared";
import {
  getMembersAdminClient,
  requireMembersUser,
} from "@/app/dashboard/members/_lib/server";

export {
  MANAGER_ROLES,
  isClubManagerProfile,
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
};

export type DashboardAccess = {
  user: User;
  profile: DashboardProfile | null;
  clubId: string | null;
  canManageClub: boolean;
  role: string | null;
};

export const getDashboardAccess = cache(async (): Promise<DashboardAccess> => {
  const user = await requireMembersUser();
  const supabase = getMembersAdminClient();
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, role, is_owner, club_id, full_name, email")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error("Unable to verify dashboard permissions.");
  }

  const normalized = profile
    ? {
        id: profile.id,
        role: profile.role,
        is_owner: Boolean(profile.is_owner),
        club_id: profile.club_id ?? null,
        full_name: profile.full_name ?? null,
        email: profile.email ?? null,
      }
    : null;

  return {
    user,
    profile: normalized,
    clubId: normalized?.club_id ?? null,
    canManageClub: normalized ? isClubManagerProfile(normalized) : false,
    role: normalized?.role ?? null,
  };
});

export async function requireClubManager(options?: {
  /** Where non-managers are sent. Defaults to the safe access page. */
  redirectTo?: string;
}): Promise<DashboardAccess & { clubId: string; profile: DashboardProfile }> {
  const access = await getDashboardAccess();
  const redirectTo = options?.redirectTo ?? "/dashboard/access";

  if (!access.profile || !access.clubId || !access.canManageClub) {
    redirect(redirectTo);
  }

  return {
    ...access,
    clubId: access.clubId,
    profile: access.profile,
  };
}
