/**
 * Explicit Member / Coach contact / login identity helpers.
 * Email and name matches are never treated as identity proof.
 */

import {
  isClubManagerProfile,
  isClubOwnerProfile,
} from "@/app/dashboard/_lib/authz-shared";

export type CoachIdentityProfile = {
  id: string;
  role: string | null;
  is_owner: boolean | null;
  club_id: string | null;
  coach_access?: boolean | null;
  full_name?: string | null;
};

export function profileHasCoachAccess(profile: {
  role: string | null | undefined;
  coach_access?: boolean | null;
}): boolean {
  if (typeof profile.coach_access === "boolean") {
    return profile.coach_access;
  }

  return profile.role === "coach";
}

export function coachAccessLabel(enabled: boolean): "Enabled" | "Not enabled" {
  return enabled ? "Enabled" : "Not enabled";
}

export function linkedYesNo(linked: boolean): "Yes" | "No" {
  return linked ? "Yes" : "No";
}

export function memberLinkLabel(linked: boolean): "Member linked" | "Not linked" {
  return linked ? "Member linked" : "Not linked";
}

export function loginLinkLabel(
  linked: boolean
): "Login linked" | "No login linked" {
  return linked ? "Login linked" : "No login linked";
}

export function coachActivityLabel(active: boolean): "Active" | "Inactive" {
  return active ? "Active" : "Inactive";
}

export function coachAccessStatusLabel(
  enabled: boolean
): "Coach access enabled" | "Coach access disabled" {
  return enabled ? "Coach access enabled" : "Coach access disabled";
}

export function loginProfileRoleLabel(profile: {
  role: string | null | undefined;
  is_owner?: boolean | null;
}): string {
  if (profile.is_owner || profile.role === "owner") {
    return "Owner";
  }

  if (
    isClubManagerProfile({
      role: profile.role ?? null,
      is_owner: profile.is_owner ?? null,
    })
  ) {
    return "Administrator";
  }

  if (profile.role === "coach") {
    return "Coach";
  }

  if (profile.role === "member") {
    return "Member";
  }

  return profile.role?.trim() || "Login";
}

export function linkedLoginDisplayName(fullName: string | null | undefined): string {
  const name = fullName?.trim() ?? "";
  return name || "Linked login";
}

export function decideMemberCoachLink(input: {
  managerClubId: string | null;
  memberClubId: string | null;
  coachClubId?: string | null;
  existingCoachIdForMember: string | null;
  requestedCoachId?: string | null;
  coachAlreadyLinkedMemberId?: number | null;
  memberId: number;
}):
  | { ok: true; action: "existing"; coachId: string }
  | { ok: true; action: "create" }
  | { ok: true; action: "link"; coachId: string }
  | { ok: false; message: string } {
  if (!input.managerClubId) {
    return { ok: false, message: "Club not found." };
  }

  if (!input.memberClubId || input.memberClubId !== input.managerClubId) {
    return { ok: false, message: "Member not found." };
  }

  if (input.existingCoachIdForMember) {
    if (
      input.requestedCoachId &&
      input.requestedCoachId !== input.existingCoachIdForMember
    ) {
      return {
        ok: false,
        message: "This member is already linked to a coach contact.",
      };
    }

    return {
      ok: true,
      action: "existing",
      coachId: input.existingCoachIdForMember,
    };
  }

  if (!input.requestedCoachId) {
    return { ok: true, action: "create" };
  }

  if (!input.coachClubId || input.coachClubId !== input.managerClubId) {
    return { ok: false, message: "Coach not found." };
  }

  if (
    input.coachAlreadyLinkedMemberId != null &&
    input.coachAlreadyLinkedMemberId !== input.memberId
  ) {
    return {
      ok: false,
      message: "This coach contact is already linked to another member.",
    };
  }

  return { ok: true, action: "link", coachId: input.requestedCoachId };
}

export function decideGrantCoachAccess(input: {
  managerClubId: string | null;
  coachClubId: string | null;
  coachProfileId: string | null;
  target: CoachIdentityProfile | null;
  profileAlreadyLinkedCoachId: string | null;
  coachId: string;
}): { ok: true; preserveRole: boolean } | { ok: false; message: string } {
  if (!input.managerClubId) {
    return { ok: false, message: "Club not found." };
  }

  if (!input.coachClubId || input.coachClubId !== input.managerClubId) {
    return { ok: false, message: "Coach not found." };
  }

  if (!input.target) {
    return { ok: false, message: "Verified login was not found." };
  }

  if (!input.target.club_id || input.target.club_id !== input.managerClubId) {
    return { ok: false, message: "That login is outside this club." };
  }

  if (input.coachProfileId && input.coachProfileId !== input.target.id) {
    return {
      ok: false,
      message: "This coach contact is already linked to another login.",
    };
  }

  if (
    input.profileAlreadyLinkedCoachId &&
    input.profileAlreadyLinkedCoachId !== input.coachId
  ) {
    return {
      ok: false,
      message: "That login is already linked to another coach contact.",
    };
  }

  return {
    ok: true,
    preserveRole: isClubManagerProfile({
      role: input.target.role,
      is_owner: input.target.is_owner,
    }),
  };
}

export function decideCoachLoginUnlink(input: {
  profileLoad: "found" | "missing" | "error";
  profileHasCoachAccess: boolean;
}): { ok: true } | { ok: false; message: string } {
  if (input.profileLoad === "error") {
    return {
      ok: false,
      message: "Could not verify coach access for this login.",
    };
  }

  if (input.profileLoad === "found" && input.profileHasCoachAccess) {
    return {
      ok: false,
      message: "Remove coach access before unlinking this login.",
    };
  }

  return { ok: true };
}

export function nextRoleAfterCoachAccessGrant(profile: CoachIdentityProfile): string {
  if (
    isClubManagerProfile({
      role: profile.role,
      is_owner: profile.is_owner,
    })
  ) {
    return profile.role ?? "admin";
  }

  if (profile.role === "coach") {
    return "coach";
  }

  return profile.role ?? "member";
}

export function nextRoleAfterCoachAccessRevoke(profile: CoachIdentityProfile): string {
  if (profile.is_owner || profile.role === "owner") {
    return profile.role === "coach" ? "owner" : profile.role ?? "owner";
  }

  if (
    isClubManagerProfile({
      role: profile.role,
      is_owner: profile.is_owner,
    })
  ) {
    return profile.role === "coach" ? "admin" : profile.role ?? "admin";
  }

  if (profile.role === "coach") {
    return "member";
  }

  return profile.role ?? "member";
}

export function resolveCoachPhotoSource(input: {
  coachPhotoPath: string | null | undefined;
  memberPhotoPath: string | null | undefined;
}): {
  path: string | null;
  source: "coach" | "member" | "none";
} {
  if (input.coachPhotoPath) {
    return { path: input.coachPhotoPath, source: "coach" };
  }

  if (input.memberPhotoPath) {
    return { path: input.memberPhotoPath, source: "member" };
  }

  return { path: null, source: "none" };
}

export function unverifiedEmailMatchCreatesLink(): false {
  return false;
}

export function isLoginRoleChangeActor(profile: {
  role: string | null | undefined;
  is_owner: boolean | null | undefined;
}): boolean {
  if ((profile.role ?? "") === "superadmin") {
    return false;
  }

  return isClubOwnerProfile(profile) || profile.role === "admin";
}

export function decideMemberToCoachRoleChange(input: {
  actorId: string | null;
  actorClubId: string | null;
  actor: {
    role: string | null;
    is_owner: boolean | null;
  } | null;
  coachClubId: string | null;
  coachProfileId: string | null;
  target: CoachIdentityProfile | null;
}): { ok: true } | { ok: false; message: string } {
  if (!input.actorId || !input.actor || !input.actorClubId) {
    return {
      ok: false,
      message: "You do not have permission to change this login role.",
    };
  }

  if (!isLoginRoleChangeActor(input.actor)) {
    return {
      ok: false,
      message:
        "Only the club OWNER or an administrator can change a login role to Coach.",
    };
  }

  if (!input.coachClubId || input.coachClubId !== input.actorClubId) {
    return { ok: false, message: "Coach not found." };
  }

  if (!input.coachProfileId) {
    return { ok: false, message: "This coach contact has no linked login." };
  }

  if (input.coachProfileId === input.actorId) {
    return { ok: false, message: "You cannot change your own login role." };
  }

  if (!input.target) {
    return { ok: false, message: "Linked login was not found." };
  }

  if (!input.target.club_id || input.target.club_id !== input.actorClubId) {
    return { ok: false, message: "That login is outside this club." };
  }

  if (
    input.target.is_owner ||
    input.target.role === "owner" ||
    input.target.role === "admin" ||
    input.target.role === "superadmin"
  ) {
    return {
      ok: false,
      message:
        "OWNER, administrator, and superadmin logins cannot be changed here.",
    };
  }

  if (input.target.role !== "member") {
    return {
      ok: false,
      message: "Only a Member login role can be changed to Coach.",
    };
  }

  if (input.target.coach_access !== true) {
    return {
      ok: false,
      message:
        "Coach access must already be enabled before changing the login role.",
    };
  }

  return { ok: true };
}
