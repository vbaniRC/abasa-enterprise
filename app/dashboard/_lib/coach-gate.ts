import "server-only";

import { redirect } from "next/navigation";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import type { DashboardAccess, DashboardProfile } from "@/app/dashboard/_lib/authz";

export type CoachAccess = DashboardAccess & {
  profile: DashboardProfile;
  clubId: string;
  role: "coach";
};

/**
 * Coach product gate: authenticated coach profile with a Club.
 * Does not require Session assignment (list may be empty).
 */
export async function requireClubCoach(options?: {
  redirectTo?: string;
}): Promise<CoachAccess> {
  const access = await getDashboardAccess();
  const redirectTo = options?.redirectTo ?? "/dashboard/access";

  if (
    !access.profile ||
    access.role !== "coach" ||
    !access.clubId ||
    access.canManageClub
  ) {
    redirect(redirectTo);
  }

  return {
    ...access,
    profile: access.profile,
    clubId: access.clubId,
    role: "coach",
  };
}
