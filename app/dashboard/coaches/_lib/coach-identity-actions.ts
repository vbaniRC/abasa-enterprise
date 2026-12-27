"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  getMembersAdminClient,
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";
import {
  coachEmailTaken,
  isFailure,
  parseCoachId,
} from "@/app/dashboard/coaches/_lib/coach-input";
import {
  coachMutationMessage,
  decideCoachMutation,
  readCoachManagementWritesEnabled,
} from "@/app/dashboard/coaches/_lib/coach-management-gate";
import {
  probeCoachSchemaLive,
  probeLoginRoleChangeReady,
} from "@/app/dashboard/coaches/_lib/coach-schema";
import {
  decideCoachLoginUnlink,
  decideGrantCoachAccess,
  decideMemberCoachLink,
  decideMemberToCoachRoleChange,
  isLoginRoleChangeActor,
  nextRoleAfterCoachAccessGrant,
  nextRoleAfterCoachAccessRevoke,
  profileHasCoachAccess,
  type CoachIdentityProfile,
} from "@/app/dashboard/coaches/_lib/coach-identity";

export type CoachIdentityActionResult =
  | { ok: true; message: string; coachId?: string }
  | { ok: false; message: string };

type MemberRow = {
  id: number;
  club_id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  active: boolean;
};

type CoachLinkRow = {
  id: string;
  club_id: string;
  member_id: number | null;
  profile_id: string | null;
  first_name: string;
  last_name: string;
  email: string;
  active: boolean;
};

function parseMemberId(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

async function rejectClosedWrites(): Promise<CoachIdentityActionResult | null> {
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

  if (!schema.identityReady) {
    return {
      ok: false,
      message: "Coach identity linking is being prepared and is not yet available.",
    };
  }

  return null;
}

async function loadClubMember(clubId: string, memberId: number) {
  const admin = getMembersAdminClient();
  const { data, error } = await admin
    .from("members")
    .select("id, club_id, first_name, last_name, email, phone, active")
    .eq("id", memberId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    return null;
  }

  return (data as MemberRow | null) ?? null;
}

async function loadCoachByMember(clubId: string, memberId: number) {
  const admin = getMembersAdminClient();
  const { data, error } = await admin
    .from("coaches")
    .select("id, club_id, member_id, profile_id, first_name, last_name, email, active")
    .eq("club_id", clubId)
    .eq("member_id", memberId)
    .maybeSingle();

  if (error) {
    return null;
  }

  return (data as CoachLinkRow | null) ?? null;
}

async function loadClubCoach(clubId: string, coachId: string) {
  const admin = getMembersAdminClient();
  const { data, error } = await admin
    .from("coaches")
    .select("id, club_id, member_id, profile_id, first_name, last_name, email, active")
    .eq("id", coachId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    return null;
  }

  return (data as CoachLinkRow | null) ?? null;
}

export async function getMemberCoachLinkState(memberIdInput: unknown): Promise<
  | {
      ok: true;
      memberId: number;
      linkedCoachId: string | null;
      linkedCoachName: string | null;
      identityReady: boolean;
      canWrite: boolean;
      unlinkedCoaches: Array<{ id: string; name: string }>;
    }
  | { ok: false; message: string }
> {
  const access = await requireClubManager();
  const memberId = parseMemberId(memberIdInput);

  if (!access.clubId || !memberId) {
    return { ok: false, message: "Member not found." };
  }

  const member = await loadClubMember(access.clubId, memberId);
  if (!member) {
    return { ok: false, message: "Member not found." };
  }

  const schema = await probeCoachSchemaLive();
  if (!schema.identityReady) {
    return {
      ok: true,
      memberId,
      linkedCoachId: null,
      linkedCoachName: null,
      identityReady: false,
      canWrite: false,
      unlinkedCoaches: [],
    };
  }

  const linked = await loadCoachByMember(access.clubId, memberId);
  const admin = getMembersAdminClient();
  const { data: coaches } = await admin
    .from("coaches")
    .select("id, first_name, last_name, member_id, club_id")
    .eq("club_id", access.clubId)
    .is("member_id", null)
    .order("last_name", { ascending: true });

  return {
    ok: true,
    memberId,
    linkedCoachId: linked?.id ?? null,
    linkedCoachName: linked
      ? `${linked.first_name} ${linked.last_name}`.trim()
      : null,
    identityReady: true,
    canWrite:
      readCoachManagementWritesEnabled() &&
      schema.columnsReady &&
      schema.rlsVerified,
    unlinkedCoaches: ((coaches ?? []) as Array<{
      id: string;
      first_name: string;
      last_name: string;
      club_id: string;
    }>)
      .filter((row) => row.club_id === access.clubId)
      .map((row) => ({
        id: row.id,
        name: `${row.first_name} ${row.last_name}`.trim(),
      })),
  };
}

export async function assignMemberAsCoach(input: {
  memberId: unknown;
  existingCoachId?: unknown;
  clientClubId?: unknown;
}): Promise<CoachIdentityActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();
  if (blocked) {
    return blocked;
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

  const memberId = parseMemberId(input.memberId);
  if (!memberId) {
    return { ok: false, message: "Member not found." };
  }

  const member = await loadClubMember(access.clubId, memberId);
  const existing = member
    ? await loadCoachByMember(access.clubId, memberId)
    : null;
  if (
    input.existingCoachId != null &&
    input.existingCoachId !== "" &&
    !parseCoachId(input.existingCoachId)
  ) {
    return { ok: false, message: "Coach not found." };
  }

  const requestedCoachId =
    typeof input.existingCoachId === "string" && input.existingCoachId
      ? parseCoachId(input.existingCoachId)
      : null;
  const requestedCoach = requestedCoachId
    ? await loadClubCoach(access.clubId, requestedCoachId)
    : null;

  const decision = decideMemberCoachLink({
    managerClubId: access.clubId,
    memberClubId: member?.club_id ?? null,
    coachClubId: requestedCoach?.club_id ?? null,
    existingCoachIdForMember: existing?.id ?? null,
    requestedCoachId,
    coachAlreadyLinkedMemberId: requestedCoach?.member_id ?? null,
    memberId,
  });

  if (isFailure(decision)) {
    return decision;
  }

  if (decision.action === "existing") {
    return {
      ok: true,
      message: "This member is already linked to a coach contact.",
      coachId: decision.coachId,
    };
  }

  const admin = getMembersAdminClient();

  if (decision.action === "link") {
    const { data, error } = await admin
      .from("coaches")
      .update({ member_id: memberId })
      .eq("id", decision.coachId)
      .eq("club_id", access.clubId)
      .is("member_id", null)
      .select("id, club_id, member_id")
      .maybeSingle();

    if (error || !data || data.club_id !== access.clubId || data.member_id !== memberId) {
      const raced = await loadCoachByMember(access.clubId, memberId);
      if (raced) {
        return {
          ok: true,
          message: "This member is already linked to a coach contact.",
          coachId: raced.id,
        };
      }
      return { ok: false, message: "Could not link this coach contact." };
    }

    revalidatePath("/dashboard/members");
    revalidatePath(`/dashboard/members/${memberId}`);
    revalidatePath("/dashboard/coaches");
    revalidatePath(`/dashboard/coaches/${decision.coachId}`);
    return {
      ok: true,
      message: "Member linked to the existing coach contact.",
      coachId: decision.coachId,
    };
  }

  if (!member) {
    return { ok: false, message: "Member not found." };
  }

  const email = (member.email ?? "").trim();
  if (!email) {
    return {
      ok: false,
      message: "Add an email address to this member before creating a coach contact.",
    };
  }

  const { data: clubEmails } = await admin
    .from("coaches")
    .select("id, email, club_id")
    .eq("club_id", access.clubId);

  if (
    coachEmailTaken(
      email,
      ((clubEmails ?? []) as Array<{ id: string; email: string; club_id: string }>)
        .filter((row) => row.club_id === access.clubId)
        .map((row) => ({ id: row.id, email: row.email }))
    )
  ) {
    return {
      ok: false,
      message:
        "A coach contact with this email already exists. Link that contact explicitly instead of matching by email.",
    };
  }

  const { data, error } = await admin
    .from("coaches")
    .insert({
      club_id: access.clubId,
      first_name: member.first_name,
      last_name: member.last_name,
      email,
      phone: member.phone,
      active: member.active,
      profile_id: null,
      member_id: memberId,
    })
    .select("id, club_id, member_id, profile_id")
    .single();

  if (error || !data) {
    const raced = await loadCoachByMember(access.clubId, memberId);
    if (raced) {
      return {
        ok: true,
        message: "This member is already linked to a coach contact.",
        coachId: raced.id,
      };
    }
    return { ok: false, message: "Could not create this coach contact." };
  }

  if (
    data.club_id !== access.clubId ||
    data.member_id !== memberId ||
    data.profile_id != null
  ) {
    await admin.from("coaches").delete().eq("id", data.id).eq("club_id", access.clubId);
    return { ok: false, message: "Could not create this coach contact." };
  }

  revalidatePath("/dashboard/members");
  revalidatePath(`/dashboard/members/${memberId}`);
  revalidatePath("/dashboard/coaches");
  return {
    ok: true,
    message: "Member assigned as a coach contact. Login access was not changed.",
    coachId: data.id,
  };
}

export async function linkCoachToMember(input: {
  coachId: unknown;
  memberId: unknown;
}): Promise<CoachIdentityActionResult> {
  return assignMemberAsCoach({
    memberId: input.memberId,
    existingCoachId: input.coachId,
  });
}

export async function unlinkCoachMember(input: {
  coachId: unknown;
}): Promise<CoachIdentityActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();
  if (blocked) {
    return blocked;
  }

  const coachId = parseCoachId(input.coachId);
  if (!access.clubId || !coachId) {
    return { ok: false, message: "Coach not found." };
  }

  const coach = await loadClubCoach(access.clubId, coachId);
  if (!coach) {
    return { ok: false, message: "Coach not found." };
  }

  if (coach.member_id == null) {
    return { ok: true, message: "This coach contact is not linked to a member.", coachId };
  }

  const admin = getMembersAdminClient();
  const { error } = await admin
    .from("coaches")
    .update({ member_id: null })
    .eq("id", coachId)
    .eq("club_id", access.clubId);

  if (error) {
    return { ok: false, message: "Could not unlink this member." };
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);
  revalidatePath("/dashboard/members");
  revalidatePath(`/dashboard/members/${coach.member_id}`);
  return {
    ok: true,
    message: "Member unlinked. The member record and coach contact were kept.",
    coachId,
  };
}

export async function unlinkCoachLogin(input: {
  coachId: unknown;
}): Promise<CoachIdentityActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();
  if (blocked) {
    return blocked;
  }

  const coachId = parseCoachId(input.coachId);
  if (!access.clubId || !coachId) {
    return { ok: false, message: "Coach not found." };
  }

  const coach = await loadClubCoach(access.clubId, coachId);
  if (!coach) {
    return { ok: false, message: "Coach not found." };
  }

  if (!coach.profile_id) {
    return {
      ok: true,
      message: "This coach contact is not linked to a login.",
      coachId,
    };
  }

  const loaded = await loadClubProfile(access.clubId, coach.profile_id);
  const decision = decideCoachLoginUnlink({
    profileLoad: loaded.status,
    profileHasCoachAccess:
      loaded.status === "found" ? profileHasCoachAccess(loaded.profile) : false,
  });
  if (isFailure(decision)) {
    return decision;
  }

  const admin = getMembersAdminClient();
  const { data, error } = await admin
    .from("coaches")
    .update({ profile_id: null })
    .eq("id", coachId)
    .eq("club_id", access.clubId)
    .eq("profile_id", coach.profile_id)
    .select("id, club_id, profile_id")
    .maybeSingle();

  if (error || !data || data.profile_id != null) {
    return { ok: false, message: "Could not unlink this login." };
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);
  return {
    ok: true,
    message:
      "Login unlinked. The Auth account, profile, coach contact, and training history were kept.",
    coachId,
  };
}

async function loadClubProfile(
  clubId: string,
  profileId: string,
  includeCoachAccess = true
): Promise<
  | { status: "found"; profile: CoachIdentityProfile }
  | { status: "missing" }
  | { status: "error" }
> {
  const admin = getMembersAdminClient();
  const query = includeCoachAccess
    ? admin
        .from("profiles")
        .select("id, role, is_owner, club_id, coach_access, full_name")
        .eq("id", profileId)
        .eq("club_id", clubId)
        .maybeSingle()
    : admin
        .from("profiles")
        .select("id, role, is_owner, club_id, full_name")
        .eq("id", profileId)
        .eq("club_id", clubId)
        .maybeSingle();
  const { data, error } = await query;

  if (error) {
    return { status: "error" };
  }

  if (!data) {
    return { status: "missing" };
  }

  return { status: "found", profile: data as CoachIdentityProfile };
}

export async function listCoachAccessCandidates(coachIdInput: unknown): Promise<
  | {
      ok: true;
      candidates: Array<{ id: string; label: string; role: string }>;
    }
  | { ok: false; message: string }
> {
  const access = await requireClubManager();
  const coachId = parseCoachId(coachIdInput);
  if (!access.clubId || !coachId) {
    return { ok: false, message: "Coach not found." };
  }

  const coach = await loadClubCoach(access.clubId, coachId);
  if (!coach) {
    return { ok: false, message: "Coach not found." };
  }

  const admin = getMembersAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .select("id, full_name, email, role, club_id")
    .eq("club_id", access.clubId)
    .order("full_name", { ascending: true });

  if (error) {
    return { ok: false, message: "Could not load club logins." };
  }

  return {
    ok: true,
    candidates: ((data ?? []) as Array<{
      id: string;
      full_name: string | null;
      email: string | null;
      role: string | null;
      club_id: string | null;
    }>)
      .filter((row) => row.club_id === access.clubId)
      .map((row) => ({
        id: row.id,
        role: row.role ?? "unknown",
        label: `${row.full_name || "Unnamed login"} (${row.role || "no role"})`,
      })),
  };
}

export async function grantCoachAccess(input: {
  coachId: unknown;
  profileId: unknown;
}): Promise<CoachIdentityActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();
  if (blocked) {
    return blocked;
  }

  const coachId = parseCoachId(input.coachId);
  const profileId = parseCoachId(input.profileId);
  if (!access.clubId || !coachId || !profileId) {
    return { ok: false, message: "Coach or login was not found." };
  }

  const coach = await loadClubCoach(access.clubId, coachId);
  const loaded = await loadClubProfile(access.clubId, profileId);
  if (loaded.status === "error") {
    return { ok: false, message: "Could not verify this login." };
  }

  const target = loaded.status === "found" ? loaded.profile : null;
  const admin = getMembersAdminClient();
  const { data: linkedElsewhere } = await admin
    .from("coaches")
    .select("id, club_id")
    .eq("profile_id", profileId)
    .maybeSingle();

  const decision = decideGrantCoachAccess({
    managerClubId: access.clubId,
    coachClubId: coach?.club_id ?? null,
    coachProfileId: coach?.profile_id ?? null,
    target,
    profileAlreadyLinkedCoachId:
      linkedElsewhere && linkedElsewhere.club_id === access.clubId
        ? linkedElsewhere.id
        : linkedElsewhere
          ? "other-club"
          : null,
    coachId,
  });

  if (isFailure(decision)) {
    return decision;
  }

  if (!target) {
    return { ok: false, message: "Verified login was not found." };
  }

  const alreadyLinked = coach?.profile_id === profileId;

  const { data: linked, error: linkError } = await admin
    .from("coaches")
    .update({ profile_id: profileId })
    .eq("id", coachId)
    .eq("club_id", access.clubId)
    .or(`profile_id.is.null,profile_id.eq.${profileId}`)
    .select("id, club_id, profile_id")
    .maybeSingle();

  if (linkError || !linked || linked.profile_id !== profileId) {
    return { ok: false, message: "Could not link this coach contact to the verified login." };
  }

  const nextRole = nextRoleAfterCoachAccessGrant(target);
  const { error: profileError } = await admin
    .from("profiles")
    .update({
      coach_access: true,
      role: nextRole,
    })
    .eq("id", profileId)
    .eq("club_id", access.clubId);

  if (profileError) {
    if (!alreadyLinked) {
      await admin
        .from("coaches")
        .update({ profile_id: null })
        .eq("id", coachId)
        .eq("club_id", access.clubId)
        .eq("profile_id", profileId);
    }
    return {
      ok: false,
      message: "Could not enable coach access.",
    };
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);
  return {
    ok: true,
    message: decision.preserveRole
      ? "Coach access enabled. Existing manager permissions were preserved."
      : "Coach access enabled for the verified login.",
    coachId,
  };
}

export async function revokeCoachAccess(input: {
  coachId: unknown;
}): Promise<CoachIdentityActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();
  if (blocked) {
    return blocked;
  }

  const coachId = parseCoachId(input.coachId);
  if (!access.clubId || !coachId) {
    return { ok: false, message: "Coach not found." };
  }

  const coach = await loadClubCoach(access.clubId, coachId);
  if (!coach) {
    return { ok: false, message: "Coach not found." };
  }

  if (!coach.profile_id) {
    return {
      ok: true,
      message: "This coach contact has no linked login.",
      coachId,
    };
  }

  const loaded = await loadClubProfile(access.clubId, coach.profile_id);
  if (loaded.status === "error") {
    return { ok: false, message: "Could not verify coach access for this login." };
  }

  const target = loaded.status === "found" ? loaded.profile : null;
  if (!target) {
    return { ok: false, message: "Linked login was not found in this club." };
  }

  const admin = getMembersAdminClient();
  const { error: profileError } = await admin
    .from("profiles")
    .update({
      coach_access: false,
      role: nextRoleAfterCoachAccessRevoke(target),
    })
    .eq("id", target.id)
    .eq("club_id", access.clubId);

  if (profileError) {
    return { ok: false, message: "Could not revoke coach access." };
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);
  return {
    ok: true,
    message:
      "Coach login access revoked. The coach contact, member record, and assignment history were kept.",
    coachId,
  };
}

export async function changeLoginRoleToCoach(input: {
  coachId: unknown;
  profileId: unknown;
}): Promise<CoachIdentityActionResult> {
  const access = await requireClubManager();
  const blocked = await rejectClosedWrites();
  if (blocked) {
    return blocked;
  }

  const coachId = parseCoachId(input.coachId);
  const profileId = parseCoachId(input.profileId);
  if (!access.clubId || !coachId) {
    return { ok: false, message: "Coach not found." };
  }

  if (!profileId) {
    return { ok: false, message: "This coach contact has no linked login." };
  }

  if (!isLoginRoleChangeActor(access.profile)) {
    return {
      ok: false,
      message:
        "Only the club OWNER or an administrator can change a login role to Coach.",
    };
  }

  const roleChangeReady = await probeLoginRoleChangeReady();
  if (!roleChangeReady) {
    return {
      ok: false,
      message: "Login role changes are being prepared and are not yet available.",
    };
  }

  const coach = await loadClubCoach(access.clubId, coachId);
  if (!coach) {
    return { ok: false, message: "Coach not found." };
  }

  if (coach.profile_id !== profileId) {
    return {
      ok: false,
      message: "This login role could not be changed. Refresh and try again.",
    };
  }

  const loaded = coach.profile_id
    ? await loadClubProfile(access.clubId, coach.profile_id)
    : { status: "missing" as const };
  if (loaded.status === "error") {
    return { ok: false, message: "Could not verify this login." };
  }

  const decision = decideMemberToCoachRoleChange({
    actorId: access.profile.id,
    actorClubId: access.clubId,
    actor: {
      role: access.profile.role,
      is_owner: access.profile.is_owner,
    },
    coachClubId: coach.club_id,
    coachProfileId: coach.profile_id,
    target: loaded.status === "found" ? loaded.profile : null,
  });

  if (isFailure(decision)) {
    return decision;
  }

  // Invoke the atomic SECURITY DEFINER RPC with the user JWT so auth.uid() resolves.
  // Cast: @supabase/ssr 0.3 rpc generics collapse Args to never with current Database typings.
  const userClient = getMembersAuthClient();
  const { data, error } = await userClient.rpc(
    "change_login_role_member_to_coach",
    { p_coach_id: coachId, p_profile_id: profileId } as never
  );

  if (error) {
    return {
      ok: false,
      message: "This login role could not be changed. Refresh and try again.",
    };
  }

  const payload = data as
    | {
        ok?: boolean;
        message?: string;
        role?: string;
        coach_access?: boolean;
      }
    | null;

  if (
    !payload?.ok ||
    payload.role !== "coach" ||
    payload.coach_access !== true
  ) {
    return {
      ok: false,
      message:
        payload?.message ??
        "This login role could not be changed. Refresh and try again.",
    };
  }

  revalidatePath("/dashboard/coaches");
  revalidatePath(`/dashboard/coaches/${coachId}`);
  revalidatePath("/dashboard/club/members");
  return {
    ok: true,
    message:
      "Login role changed to Coach. The member record, coach contact, login, coach access, and training history were kept.",
    coachId,
  };
}

export async function getCoachIdentityState(coachIdInput: unknown): Promise<
  | {
      ok: true;
      identityReady: boolean;
      linkedMember: boolean;
      linkedMemberId: number | null;
      linkedMemberName: string | null;
      linkedLogin: boolean;
      linkedLoginId: string | null;
      linkedLoginName: string | null;
      linkedLoginRole: string | null;
      linkedLoginIsOwner: boolean;
      coachAccess: boolean;
      contactActive: boolean;
      photoPath: string | null;
      memberPhotoPath: string | null;
      canChangeLoginRoleToCoach: boolean;
    }
  | { ok: false; message: string }
> {
  const access = await requireClubManager();
  const coachId = parseCoachId(coachIdInput);
  if (!access.clubId || !coachId) {
    return { ok: false, message: "Coach not found." };
  }

  const schema = await probeCoachSchemaLive();
  const admin = getMembersAdminClient();
  const coachQuery = schema.identityReady
    ? admin
        .from("coaches")
        .select("id, club_id, active, profile_id, member_id, photo_path")
        .eq("id", coachId)
        .eq("club_id", access.clubId)
        .maybeSingle()
    : admin
        .from("coaches")
        .select("id, club_id, active, profile_id")
        .eq("id", coachId)
        .eq("club_id", access.clubId)
        .maybeSingle();

  const { data: coach, error } = await coachQuery;

  if (error || !coach || coach.club_id !== access.clubId) {
    return { ok: false, message: "Coach not found." };
  }

  let linkedMemberName: string | null = null;
  let memberPhotoPath: string | null = null;
  const memberId =
    schema.identityReady &&
    "member_id" in coach &&
    typeof coach.member_id === "number"
      ? coach.member_id
      : null;

  if (memberId) {
    const member = await loadClubMember(access.clubId, memberId);
    linkedMemberName = member
      ? `${member.first_name} ${member.last_name}`.trim()
      : null;
    if (member) {
      const { data: photo } = await admin
        .from("members")
        .select("photo_path, club_id")
        .eq("id", memberId)
        .eq("club_id", access.clubId)
        .maybeSingle();
      memberPhotoPath = photo?.photo_path ?? null;
    }
  }

  let coachAccess = false;
  let linkedLoginName: string | null = null;
  let linkedLoginRole: string | null = null;
  let linkedLoginIsOwner = false;
  if (coach.profile_id) {
    const loaded = await loadClubProfile(
      access.clubId,
      coach.profile_id,
      schema.identityReady
    );
    if (loaded.status === "error") {
      return { ok: false, message: "Could not load coach identity." };
    }
    if (loaded.status === "found") {
      coachAccess = profileHasCoachAccess(loaded.profile);
      linkedLoginName = loaded.profile.full_name?.trim() || null;
      linkedLoginRole = loaded.profile.role;
      linkedLoginIsOwner = Boolean(loaded.profile.is_owner);
    }
  }

  const roleChangeReady = await probeLoginRoleChangeReady();
  const roleChangeDecision = decideMemberToCoachRoleChange({
    actorId: access.profile.id,
    actorClubId: access.clubId,
    actor: {
      role: access.profile.role,
      is_owner: access.profile.is_owner,
    },
    coachClubId: coach.club_id,
    coachProfileId: coach.profile_id,
    target:
      coach.profile_id && linkedLoginRole
        ? {
            id: coach.profile_id,
            role: linkedLoginRole,
            is_owner: linkedLoginIsOwner,
            club_id: access.clubId,
            coach_access: coachAccess,
            full_name: linkedLoginName,
          }
        : null,
  });

  return {
    ok: true,
    identityReady: schema.identityReady,
    linkedMember: Boolean(memberId),
    linkedMemberId: memberId,
    linkedMemberName,
    linkedLogin: Boolean(coach.profile_id),
    linkedLoginId: coach.profile_id,
    linkedLoginName,
    linkedLoginRole,
    linkedLoginIsOwner,
    coachAccess,
    contactActive: Boolean(coach.active),
    photoPath:
      schema.identityReady &&
      "photo_path" in coach &&
      typeof coach.photo_path === "string"
        ? coach.photo_path
        : null,
    memberPhotoPath,
    canChangeLoginRoleToCoach:
      schema.identityReady && roleChangeReady && roleChangeDecision.ok,
  };
}
