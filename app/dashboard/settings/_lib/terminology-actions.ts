"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  isCoachTerminologyKey,
  normalizeCoachTerminology,
} from "@/app/dashboard/coaches/_lib/coach-terminology";
import { getMembersAuthClient } from "@/app/dashboard/members/_lib/server";

export type TerminologyActionResult =
  | { ok: true; coachTerminology: string; message: string }
  | { ok: false; message: string };

function revalidateTerminologySurfaces() {
  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard/settings/terminology");
  revalidatePath("/dashboard/coaches");
}

export async function saveClubCoachTerminologyAction(
  terminology: string
): Promise<TerminologyActionResult> {
  await requireClubManager();

  if (!isCoachTerminologyKey(terminology)) {
    return { ok: false, message: "Choose a supported staff terminology." };
  }

  const supabase = getMembersAuthClient();
  const rpc = supabase.rpc.bind(supabase) as (
    fn: "save_club_coach_terminology",
    args: { p_terminology: string }
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("save_club_coach_terminology", {
    p_terminology: String(terminology),
  });

  if (error) {
    return {
      ok: false,
      message:
        "Organization terminology is not available until the C8 database migration is applied.",
    };
  }

  const payload = data as { ok?: boolean; code?: string; coach_terminology?: string } | null;
  if (!payload?.ok) {
    if (payload?.code === "invalid") {
      return { ok: false, message: "Choose a supported staff terminology." };
    }
    if (payload?.code === "forbidden") {
      return { ok: false, message: "Only club managers can change staff terminology." };
    }
    return { ok: false, message: "Staff terminology could not be saved." };
  }

  revalidateTerminologySurfaces();
  return {
    ok: true,
    coachTerminology: normalizeCoachTerminology(payload.coach_terminology),
    message: "Staff terminology saved.",
  };
}

export async function restoreDefaultClubCoachTerminologyAction(): Promise<TerminologyActionResult> {
  return saveClubCoachTerminologyAction("coach");
}
