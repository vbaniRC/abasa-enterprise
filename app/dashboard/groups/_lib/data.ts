import "server-only";

import { z } from "zod";

import { requireUserClubId } from "@/app/dashboard/members/_lib/server";
import type {
  GroupDetail,
  GroupListItem,
} from "@/app/dashboard/groups/_lib/types";

const groupIdSchema = z.string().uuid();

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
