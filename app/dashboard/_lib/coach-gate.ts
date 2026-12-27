import "server-only";

import { redirect } from "next/navigation";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import type { DashboardAccess, DashboardProfile } from "@/app/dashboard/_lib/authz";
import { hasCoachCapability } from "@/app/dashboard/_lib/authz-shared";

export type CoachAccess = DashboardAccess & {
  profile: DashboardProfile;
  clubId: string;
};

/**
 * Coach product gate: authenticated login with explicit coach capability
 * and a Club. Managers keep manager access; OWNER is not treated as a
 * coach unless coach access was granted. Session assignment is not required.
 */
export async function requireClubCoach(options?: {
  redirectTo?: string;
}): Promise<CoachAccess> {
  const access = await getDashboardAccess();
  const redirectTo = options?.redirectTo ?? "/dashboard/access";

  if (
    !access.profile ||
    !access.clubId ||
    !hasCoachCapability({
      role: access.role,
      coachAccess: access.coachAccess,
    })
  ) {
    redirect(redirectTo);
  }

  return {
    ...access,
    profile: access.profile,
    clubId: access.clubId,
  };
}
