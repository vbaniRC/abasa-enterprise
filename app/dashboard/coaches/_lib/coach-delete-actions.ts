"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { isClubOwnerProfile } from "@/app/dashboard/_lib/authz-shared";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import {
  getMemberPhotoAuthContext,
  removeMemberPhotoObject,
} from "@/app/dashboard/members/_lib/photos";
import { isFailure, parseCoachId } from "@/app/dashboard/coaches/_lib/coach-input";
import {
  coachMutationMessage,
  decideCoachMutation,
  readCoachManagementWritesEnabled,
} from "@/app/dashboard/coaches/_lib/coach-management-gate";
import { probeCoachSchemaLive } from "@/app/dashboard/coaches/_lib/coach-schema";
import {
  canOwnerDeleteCoach,
  coachDeleteBlockers,
  decideCoachDeletion,
  emptyCoachDeleteDependencies,
  type CoachDeleteDependencies,
} from "@/app/dashboard/coaches/_lib/coach-delete";
import { isCoachPhotoPathOwnedByClub } from "@/app/dashboard/coaches/_lib/coach-photos";

export type CoachDeleteActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; blockers?: string[] };

export type CoachDeletePreview =
  | {
      ok: true;
      coachId: string;
      coachName: string;
      canDelete: boolean;
      blockers: string[];
    }
  | { ok: false; message: string };

type CoachDeleteRow = {
  id: string;
  club_id: string;
  first_name: string;
  last_name: string;
  profile_id: string | null;
  member_id?: number | null;
  photo_path?: string | null;
  oib?: string | null;
  iban?: string | null;
  cijena_po_satu?: number | null;
};

async function rejectClosedWrites(): Promise<CoachDeleteActionResult | null> {
  const access = await requireClubManager();
  const schema = await probeCoachSchemaLive();
  const decision = decideCoachMutation({
    authenticated: true,
    authorised: access.canManageClub,
    clubId: access.clubId,
    writesEnabled: readCoachManagementWritesEnabled(),
    columnsReady: schema.columnsReady,
    rlsVerified: schema.rlsVerified,
  });

  if (isFailure(decision)) {
    return { ok: false, message: coachMutationMessage(decision.block) };
  }

  return null;
}

async function countRows(
  table: "schedule" | "schedule_acceptance" | "coaches_locations" | "attendance" | "notifications" | "training_session_coaches",
  column: string,
  value: string
) {
  const admin = getMembersAdminClient();
  const { count, error } = await admin
    .from(table)
    .select(column, { count: "exact", head: true })
    .eq(column as never, value);

  if (error) {
    return null;
  }

  return count ?? 0;
}

async function loadCoachForDelete(
  clubId: string,
  coachId: string,
  identityReady: boolean
) {
  const admin = getMembersAdminClient();
  const query = identityReady
    ? admin
        .from("coaches")
        .select(
          "id, club_id, first_name, last_name, profile_id, member_id, photo_path, oib, iban, cijena_po_satu"
        )
        .eq("id", coachId)
        .eq("club_id", clubId)
        .maybeSingle()
    : admin
        .from("coaches")
        .select(
          "id, club_id, first_name, last_name, profile_id, oib, iban, cijena_po_satu"
        )
        .eq("id", coachId)
        .eq("club_id", clubId)
        .maybeSingle();

  const { data, error } = await query;
  if (error) {
    return { error: true as const, coach: null };
  }

  return { error: false as const, coach: (data as CoachDeleteRow | null) ?? null };
}

async function inspectCoachDeleteDependencies(
  coach: CoachDeleteRow
): Promise<CoachDeleteDependencies | null> {
  const [
    scheduleReferences,
    scheduleAcceptances,
    locationLinks,
    attendanceRecords,
    notifications,
    trainingAssignments,
  ] = await Promise.all([
    countRows("schedule", "coach_id", coach.id),
    countRows("schedule_acceptance", "coach_id", coach.id),
    countRows("coaches_locations", "coach_id", coach.id),
    countRows("attendance", "coach_id", coach.id),
    countRows("notifications", "coach_id", coach.id),
    coach.profile_id
      ? countRows("training_session_coaches", "profile_id", coach.profile_id)
      : Promise.resolve(0),
  ]);

  if (
    scheduleReferences == null ||
    scheduleAcceptances == null ||
    locationLinks == null ||
    attendanceRecords == null ||
    notifications == null ||
    trainingAssignments == null
  ) {
    return null;
  }

  return {
    linkedMember: typeof coach.member_id === "number",
    linkedLogin: Boolean(coach.profile_id),
    scheduleReferences,
    scheduleAcceptances,
    locationLinks,
    attendanceRecords,
    notifications,
    trainingAssignments,
    compensationPresent: Boolean(
      (coach.oib && coach.oib.trim()) ||
        (coach.iban && coach.iban.trim()) ||
        coach.cijena_po_satu != null
    ),
  };
}

export async function getCoachDeletePreview(
  coachIdInput: unknown
): Promise<CoachDeletePreview> {
  const access = await requireClubManager();
  const coachId = parseCoachId(coachIdInput);

  if (!access.clubId || !coachId) {
    return { ok: false, message: "Coach not found." };
  }

  if (!canOwnerDeleteCoach(access.profile)) {
    return {
      ok: false,
      message: "Only the club OWNER can permanently delete a coach.",
    };
  }

  const schema = await probeCoachSchemaLive();
  const loaded = await loadCoachForDelete(
    access.clubId,
    coachId,
    schema.identityReady
  );

  if (loaded.error) {
    return { ok: false, message: "Could not inspect this coach." };
  }

  if (!loaded.coach || loaded.coach.club_id !== access.clubId) {
    return { ok: false, message: "Coach not found." };
  }

  const dependencies = await inspectCoachDeleteDependencies(loaded.coach);
  if (!dependencies) {
    return { ok: false, message: "Could not inspect coach dependencies." };
  }

  const blockers = coachDeleteBlockers(dependencies);
  return {
    ok: true,
    coachId,
    coachName: `${loaded.coach.first_name} ${loaded.coach.last_name}`.trim(),
    canDelete: blockers.length === 0,
    blockers,
  };
}

export async function deleteCoachContact(input: {
  coachId: unknown;
  confirmed?: unknown;
  clientClubId?: unknown;
}): Promise<CoachDeleteActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();
  if (blocked) {
    return blocked;
  }

  if (!isClubOwnerProfile(access.profile)) {
    return {
      ok: false,
      message: "Only the club OWNER can permanently delete a coach.",
    };
  }

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  if (
    input.clientClubId != null &&
    input.clientClubId !== "" &&
    input.clientClubId !== access.clubId
  ) {
    return { ok: false, message: "Club is taken from your session." };
  }

  const coachId = parseCoachId(input.coachId);
  if (!coachId) {
    return { ok: false, message: "Coach not found." };
  }

  const schema = await probeCoachSchemaLive();
  const loaded = await loadCoachForDelete(
    access.clubId,
    coachId,
    schema.identityReady
  );

  if (loaded.error) {
    return { ok: false, message: "Could not delete this coach." };
  }

  const dependencies = loaded.coach
    ? await inspectCoachDeleteDependencies(loaded.coach)
    : emptyCoachDeleteDependencies();

  if (loaded.coach && !dependencies) {
    return { ok: false, message: "Could not inspect coach dependencies." };
  }

  const decision = decideCoachDeletion({
    actor: access.profile,
    managerClubId: access.clubId,
    coachClubId: loaded.coach?.club_id ?? null,
    confirmed: input.confirmed === true,
    alreadyMissing: !loaded.coach,
    dependencies: dependencies ?? emptyCoachDeleteDependencies(),
  });

  if (isFailure(decision)) {
    return decision;
  }

  if (decision.action === "already_deleted") {
    return {
      ok: true,
      message: "This coach contact is already deleted.",
    };
  }

  const admin = getMembersAdminClient();
  const photoPath =
    schema.identityReady && typeof loaded.coach?.photo_path === "string"
      ? loaded.coach.photo_path
      : null;

  const { data, error } = await admin
    .from("coaches")
    .delete()
    .eq("id", coachId)
    .eq("club_id", access.clubId)
    .select("id, club_id")
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      message:
        "Could not delete this coach. Related records were left unchanged.",
    };
  }

  if (!data) {
    return {
      ok: true,
      message: "This coach contact is already deleted.",
    };
  }

  if (data.club_id !== access.clubId) {
    return { ok: false, message: "Could not delete this coach." };
  }

  if (
    photoPath &&
    isCoachPhotoPathOwnedByClub(photoPath, access.clubId, coachId)
  ) {
    try {
      const context = await getMemberPhotoAuthContext();
      await removeMemberPhotoObject(context.storage, photoPath);
    } catch {
      // The coach row is already gone. Member photos are never removed here.
    }
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);
  return {
    ok: true,
    message: "Coach contact permanently deleted. Related records were kept.",
  };
}
