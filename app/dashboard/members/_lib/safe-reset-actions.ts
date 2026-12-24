"use server";

import { revalidatePath } from "next/cache";

import {
  getDashboardAccess,
  isClubOwnerProfile,
} from "@/app/dashboard/_lib/authz";
import {
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";
import {
  isMemberPhotoPathOwnedByClub,
  removeMemberPhotoObject,
} from "@/app/dashboard/members/_lib/photos";
import {
  MEMBERS_SAFE_RESET_CONFIRMATION,
  MEMBERS_SAFE_RESET_PREPARED_MESSAGE,
  MEMBERS_SAFE_RESET_SCHEMA_MESSAGE,
  readMembersSafeResetWritesEnabled,
} from "@/app/dashboard/members/_lib/safe-reset-gate";
import type {
  MembersSafeResetExecuteResult,
  MembersSafeResetPreflightResult,
} from "@/app/dashboard/members/_lib/safe-reset-types";

type RpcPayload = Record<string, unknown>;

function asRecord(value: unknown): RpcPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as RpcPayload;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function schemaUnavailable(error: { code?: string; message?: string } | null) {
  const blob = `${error?.code ?? ""} ${error?.message ?? ""}`.toLowerCase();
  return (
    blob.includes("pgrst202") ||
    blob.includes("42883") ||
    blob.includes("could not find the function") ||
    blob.includes("does not exist")
  );
}

function parsePreflight(payload: RpcPayload): MembersSafeResetPreflightResult {
  if (payload.ok !== true) {
    return {
      ok: false,
      code: asString(payload.code) ?? undefined,
      message:
        asString(payload.message) ??
        "Unable to prepare the club members reset.",
    };
  }

  const clubName = asString(payload.club_name);
  const fingerprint = asString(payload.fingerprint);
  const totalMembers = asNumber(payload.total_members);
  const eligibleForDeletion = asNumber(payload.eligible_for_deletion);
  const requiringDeactivation = asNumber(payload.requiring_deactivation);
  const blockedByOtherDependencies = asNumber(
    payload.blocked_by_other_dependencies
  );
  const parentRelationshipsAffected = asNumber(
    payload.parent_relationships_affected
  );
  const groupMembershipsAffected = asNumber(payload.group_memberships_affected);
  const historicalTrainingRelationshipsPreserved = asNumber(
    payload.historical_training_relationships_preserved
  );
  const financialRecordsRequiringProtection = asNumber(
    payload.financial_records_requiring_protection
  );

  if (
    !clubName ||
    !fingerprint ||
    totalMembers == null ||
    eligibleForDeletion == null ||
    requiringDeactivation == null ||
    blockedByOtherDependencies == null ||
    parentRelationshipsAffected == null ||
    groupMembershipsAffected == null ||
    historicalTrainingRelationshipsPreserved == null ||
    financialRecordsRequiringProtection == null ||
    payload.constraints_verified !== true
  ) {
    return {
      ok: false,
      message: "Safe Reset preflight returned an incomplete result.",
    };
  }

  return {
    ok: true,
    clubName,
    totalMembers,
    eligibleForDeletion,
    requiringDeactivation,
    blockedByOtherDependencies,
    parentRelationshipsAffected,
    groupMembershipsAffected,
    historicalTrainingRelationshipsPreserved,
    financialRecordsRequiringProtection,
    fingerprint,
    writesEnabled:
      payload.writes_enabled === true && readMembersSafeResetWritesEnabled(),
    constraintsVerified: true,
  };
}

async function requireSafeResetOwner() {
  const access = await getDashboardAccess();
  if (!access.profile || !access.clubId) {
    return { ok: false as const, message: "Club not found." };
  }
  if (!isClubOwnerProfile(access.profile)) {
    return {
      ok: false as const,
      message: "Only the club owner can reset club members.",
    };
  }
  return { ok: true as const, clubId: access.clubId };
}

export async function preflightMembersSafeReset(input?: {
  clientClubId?: unknown;
}): Promise<MembersSafeResetPreflightResult> {
  const owner = await requireSafeResetOwner();
  if (!owner.ok) {
    return { ok: false, message: owner.message };
  }

  if (
    input?.clientClubId != null &&
    String(input.clientClubId) !== "" &&
    String(input.clientClubId) !== owner.clubId
  ) {
    return { ok: false, message: "Club not found." };
  }

  // User JWT client so auth.uid() resolves inside the SECURITY DEFINER RPC.
  // Cast: @supabase/ssr 0.3 rpc generics collapse Args to never with current Database typings.
  const supabase = getMembersAuthClient();
  const { data, error } = await supabase.rpc(
    "preflight_members_safe_reset" as never
  );

  if (error) {
    return {
      ok: false,
      message: schemaUnavailable(error)
        ? MEMBERS_SAFE_RESET_SCHEMA_MESSAGE
        : "Unable to prepare the club members reset.",
    };
  }

  const payload = asRecord(data);
  if (!payload) {
    return {
      ok: false,
      message: "Unable to prepare the club members reset.",
    };
  }

  return parsePreflight(payload);
}

export async function executeMembersSafeReset(input: {
  confirmation?: unknown;
  fingerprint?: unknown;
  clientClubId?: unknown;
}): Promise<MembersSafeResetExecuteResult> {
  const owner = await requireSafeResetOwner();
  if (!owner.ok) {
    return { ok: false, message: owner.message };
  }

  if (
    input.clientClubId != null &&
    String(input.clientClubId) !== "" &&
    String(input.clientClubId) !== owner.clubId
  ) {
    return { ok: false, message: "Club not found." };
  }

  if (!readMembersSafeResetWritesEnabled()) {
    return { ok: false, code: "writes_disabled", message: MEMBERS_SAFE_RESET_PREPARED_MESSAGE };
  }

  if (input.confirmation !== MEMBERS_SAFE_RESET_CONFIRMATION) {
    return {
      ok: false,
      code: "confirmation_mismatch",
      message: "Type RESET CLUB MEMBERS to confirm.",
    };
  }

  const fingerprint =
    typeof input.fingerprint === "string" ? input.fingerprint.trim() : "";
  if (!fingerprint) {
    return {
      ok: false,
      code: "stale_preflight",
      message: "Safe Reset requires a fresh server preflight.",
    };
  }

  const fresh = await preflightMembersSafeReset();
  if (fresh.ok === false) {
    return { ok: false, code: fresh.code, message: fresh.message };
  }

  if (fresh.fingerprint !== fingerprint) {
    return {
      ok: false,
      code: "stale_preflight",
      message:
        "Member data changed after the preflight. Review the latest counts and try again.",
    };
  }

  if (!fresh.writesEnabled) {
    return {
      ok: false,
      code: "writes_disabled",
      message: MEMBERS_SAFE_RESET_PREPARED_MESSAGE,
    };
  }

  const ownerBeforeExecute = await requireSafeResetOwner();
  if (!ownerBeforeExecute.ok) {
    return { ok: false, message: ownerBeforeExecute.message };
  }
  if (ownerBeforeExecute.clubId !== owner.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const supabase = getMembersAuthClient();
  const { data, error } = await supabase.rpc(
    "execute_members_safe_reset" as never,
    {
      p_confirmation: MEMBERS_SAFE_RESET_CONFIRMATION,
      p_fingerprint: fingerprint,
    } as never
  );

  if (error) {
    return {
      ok: false,
      message: schemaUnavailable(error)
        ? MEMBERS_SAFE_RESET_SCHEMA_MESSAGE
        : "Unable to reset club members.",
    };
  }

  const payload = asRecord(data);
  if (!payload || payload.ok !== true) {
    return {
      ok: false,
      code: asString(payload?.code) ?? undefined,
      message:
        asString(payload?.message) ?? "Unable to reset club members.",
    };
  }

  const deletedCount = asNumber(payload.deleted_count);
  const deactivatedCount = asNumber(payload.deactivated_count);
  const retainedProtectedCount = asNumber(payload.retained_protected_count);

  if (
    deletedCount == null ||
    deactivatedCount == null ||
    retainedProtectedCount == null
  ) {
    return {
      ok: false,
      message: "Safe Reset completed without reliable counts.",
    };
  }

  let photoCleanupIncomplete = false;
  const photoPaths = Array.isArray(payload.photo_paths)
    ? payload.photo_paths.filter((path): path is string => typeof path === "string")
    : [];

  for (const photoPath of photoPaths) {
    const parts = photoPath.split("/");
    const memberId = parts[1];
    if (
      !memberId ||
      !isMemberPhotoPathOwnedByClub(photoPath, owner.clubId, memberId)
    ) {
      photoCleanupIncomplete = true;
      continue;
    }

    try {
      const cleanupError = await removeMemberPhotoObject(
        getMembersAuthClient(),
        photoPath
      );
      if (cleanupError) {
        photoCleanupIncomplete = true;
      }
    } catch {
      photoCleanupIncomplete = true;
    }
  }

  revalidatePath("/dashboard/members");

  return {
    ok: true,
    message: photoCleanupIncomplete
      ? "Club members reset completed. Some member photo files could not be removed and need a later cleanup."
      : "Club members reset completed.",
    deletedCount,
    deactivatedCount,
    retainedProtectedCount,
    photoCleanupIncomplete,
  };
}
