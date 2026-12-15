import "server-only";

import { z } from "zod";

import { withMemberPhotoUrls } from "@/app/dashboard/members/_lib/photo-display";
import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import type { MemberStatus } from "@/app/dashboard/members/_lib/types";
import type {
  GroupDetail,
  GroupDetails,
  GroupDetailsMember,
  GroupListItem,
} from "@/app/dashboard/groups/_lib/types";

const groupIdSchema = z.string().uuid();

function toMemberStatus(active: boolean): MemberStatus {
  return active ? "active" : "inactive";
}

export async function getClubGroups(): Promise<{
  clubId: string | null;
  groups: GroupListItem[];
}> {
  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return { clubId: null, groups: [] };
  }

  const { data, error } = await supabase
    .from("groups")
    .select("id, name")
    .eq("club_id", clubId)
    .order("name", { ascending: true });

  if (error) {
    throw new Error("Unable to load groups for this club.");
  }

  return {
    clubId,
    groups: (data ?? []).map((group) => ({
      id: group.id,
      name: group.name,
    })),
  };
}

export function isValidGroupId(groupId: string) {
  return groupIdSchema.safeParse(groupId).success;
}

export async function getClubGroupById(
  groupId: string
): Promise<{ clubId: string; group: GroupDetail } | null> {
  const parsedId = groupIdSchema.safeParse(groupId);

  if (!parsedId.success) {
    return null;
  }

  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return null;
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select(
      "id, program_id, name, level, age_group, description, min_age, max_age"
    )
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (groupError) {
    throw new Error("Unable to load this group.");
  }

  if (!group) {
    return null;
  }

  return {
    clubId,
    group: {
      id: group.id,
      program_id: group.program_id,
      name: group.name,
      level: group.level ?? null,
      age_group: group.age_group ?? null,
      description: group.description ?? null,
      min_age: group.min_age ?? null,
      max_age: group.max_age ?? null,
    },
  };
}

export async function getClubGroupDetails(
  groupId: string
): Promise<{ clubId: string; group: GroupDetails } | null> {
  const parsedId = groupIdSchema.safeParse(groupId);

  if (!parsedId.success) {
    return null;
  }

  const { supabase, clubId } = await requireUserClubId();

  if (!clubId) {
    return null;
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select(
      "id, program_id, name, level, age_group, description, min_age, max_age"
    )
    .eq("id", parsedId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (groupError) {
    throw new Error("Unable to load this group.");
  }

  if (!group) {
    return null;
  }

  const { data: program, error: programError } = await supabase
    .from("programs")
    .select("id, name")
    .eq("id", group.program_id)
    .eq("club_id", clubId)
    .maybeSingle();

  if (programError) {
    throw new Error("Unable to load the program for this group.");
  }

  const { data: memberships, error: membershipsError } = await supabase
    .from("members_groups")
    .select("member_id")
    .eq("group_id", group.id);

  if (membershipsError) {
    throw new Error("Unable to load members for this group.");
  }

  const memberIds = Array.from(
    new Set(
      (memberships ?? [])
        .map((row) => row.member_id)
        .filter((memberId): memberId is number => typeof memberId === "number")
    )
  );

  let members: GroupDetailsMember[] = [];

  if (memberIds.length > 0) {
    const { data: memberRows, error: membersError } = await supabase
      .from("members")
      .select(
        "id, club_id, first_name, last_name, email, phone, date_of_birth, active, created_at, photo_path"
      )
      .in("id", memberIds)
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true });

    if (membersError) {
      throw new Error("Unable to load members for this group.");
    }

    const memberRecords = (memberRows ?? []).map((member) => ({
      ...member,
      photo_path: member.photo_path ?? null,
      // Group roster does not select identity columns; pad for MemberRecord.
      external_code: null,
      oib: null,
      gender: null,
      address: null,
      status: toMemberStatus(member.active),
    }));

    const membersWithPhotos = await withMemberPhotoUrls(memberRecords);

    members = membersWithPhotos.map((member) => ({
      id: member.id,
      first_name: member.first_name,
      last_name: member.last_name,
      status: member.status,
      photoUrl: member.photoUrl,
    }));
  }

  return {
    clubId,
    group: {
      id: group.id,
      name: group.name,
      program_id: group.program_id,
      program_name: program?.name ?? null,
      level: group.level ?? null,
      age_group: group.age_group ?? null,
      description: group.description ?? null,
      min_age: group.min_age ?? null,
      max_age: group.max_age ?? null,
      members,
    },
  };
}
