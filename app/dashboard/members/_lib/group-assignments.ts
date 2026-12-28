import "server-only";

import { z } from "zod";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import type {
  MemberAssignmentProgram,
  MemberGroupAssignmentData,
} from "@/app/dashboard/members/_lib/types";

const memberIdSchema = z.coerce.number().int().positive();

type VerifiedMemberRef = {
  id: number;
  club_id: string;
};

/**
 * Loads club-scoped Programs/Groups and the Member's current group assignments.
 * Programs with zero Groups are omitted from the UI model (documented empty-state behaviour).
 *
 * When the caller already loaded the Member through getMemberById, pass that
 * club-scoped row to skip a second members lookup. Session, manager role, and
 * club_id are still revalidated from the authenticated profile.
 */
export async function getMemberGroupAssignmentData(
  memberId: number | string,
  options?: { verifiedMember?: VerifiedMemberRef | null }
): Promise<MemberGroupAssignmentData | null> {
  const parsedMemberId = memberIdSchema.safeParse(memberId);

  if (!parsedMemberId.success) {
    return null;
  }

  const access = await requireClubManager();
  const clubId = access.clubId;
  const supabase = getMembersAdminClient();

  if (!clubId) {
    return null;
  }

  const verifiedMember = options?.verifiedMember;
  const canReuseVerifiedMember =
    verifiedMember != null &&
    verifiedMember.id === parsedMemberId.data &&
    verifiedMember.club_id === clubId;

  if (!canReuseVerifiedMember) {
    const { data: member, error: memberError } = await supabase
      .from("members")
      .select("id")
      .eq("id", parsedMemberId.data)
      .eq("club_id", clubId)
      .maybeSingle();

    if (memberError) {
      throw new Error(memberError.message);
    }

    if (!member) {
      return null;
    }
  }

  const [{ data: programs, error: programsError }, { data: groups, error: groupsError }] =
    await Promise.all([
      supabase
        .from("programs")
        .select("id, name")
        .eq("club_id", clubId)
        .order("name", { ascending: true }),
      supabase
        .from("groups")
        .select("id, name, program_id, level, age_group")
        .eq("club_id", clubId)
        .order("name", { ascending: true }),
    ]);

  if (programsError) {
    throw new Error(programsError.message);
  }

  if (groupsError) {
    throw new Error(groupsError.message);
  }

  const clubGroupIds = new Set((groups ?? []).map((group) => group.id));

  const { data: memberships, error: membershipsError } = await supabase
    .from("members_groups")
    .select("group_id")
    .eq("member_id", parsedMemberId.data);

  if (membershipsError) {
    throw new Error(membershipsError.message);
  }

  const selectedGroupIds = Array.from(
    new Set(
      (memberships ?? [])
        .map((row) => row.group_id)
        .filter((groupId): groupId is string => Boolean(groupId) && clubGroupIds.has(groupId))
    )
  ).sort();

  const groupsByProgramId = new Map<string, MemberAssignmentProgram["groups"]>();

  for (const group of groups ?? []) {
    const list = groupsByProgramId.get(group.program_id) ?? [];
    list.push({
      id: group.id,
      name: group.name,
      level: group.level ?? null,
      ageGroup: group.age_group ?? null,
    });
    groupsByProgramId.set(group.program_id, list);
  }

  // Omit Programs that currently have no Groups from the checkbox UI.
  const assignmentPrograms: MemberAssignmentProgram[] = (programs ?? [])
    .map((program) => ({
      id: program.id,
      name: program.name,
      groups: groupsByProgramId.get(program.id) ?? [],
    }))
    .filter((program) => program.groups.length > 0);

  return {
    memberId: parsedMemberId.data,
    programs: assignmentPrograms,
    selectedGroupIds,
    hasClubPrograms: (programs ?? []).length > 0,
    hasClubGroups: (groups ?? []).length > 0,
  };
}
