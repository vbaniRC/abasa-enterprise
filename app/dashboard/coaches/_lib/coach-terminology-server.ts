import "server-only";

import { cache } from "react";

import { getDashboardAccess } from "@/app/dashboard/_lib/authz";
import {
  COACH_TERMINOLOGY_DEFAULT,
  normalizeCoachTerminology,
  resolveCoachTerminology,
  type CoachTerminologyCopy,
  type CoachTerminologyKey,
} from "@/app/dashboard/coaches/_lib/coach-terminology";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";

/**
 * Load the authenticated club's terminology once per request.
 * Missing schema, missing row, or invalid values fall back to Coach.
 * Club identity comes from the session profile, never from the client.
 */
export const loadClubCoachTerminology = cache(
  async (): Promise<CoachTerminologyKey> => {
    const access = await getDashboardAccess();
    if (!access.clubId) return COACH_TERMINOLOGY_DEFAULT;

    const supabase = getMembersAuthClient();
    const rpc = await supabase.rpc("get_club_coach_terminology");
    if (rpc.error) {
      return COACH_TERMINOLOGY_DEFAULT;
    }

    return normalizeCoachTerminology(rpc.data);
  }
);

export const loadStaffPresentation = cache(
  async (): Promise<CoachTerminologyCopy> => {
    const key = await loadClubCoachTerminology();
    return resolveCoachTerminology(key, "en");
  }
);
