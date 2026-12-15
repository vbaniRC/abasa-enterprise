"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import type { MemberGroupAssignmentActionResult } from "@/app/dashboard/members/_lib/types";

const memberIdSchema = z.coerce.number().int().positive();
const groupIdSchema = z.string().uuid();

function getSelectedGroupIds(formData: FormData): string[] {
  const values = formData
    .getAll("groupIds")
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);

  return Array.from(new Set(values));
}

function safeErrorMessage(fallback: string) {
  return fallback;
}

export async function updateMemberGroupAssignments(
  memberId: number | string,
  _previousState: MemberGroupAssignmentActionResult,
  formData: FormData
): Promise<MemberGroupAssignmentActionResult> {
  const parsedMemberId = memberIdSchema.safeParse(memberId);

  if (!parsedMemberId.success) {
    return { ok: false, message: "Invalid member ID." };
  }

  const rawGroupIds = getSelectedGroupIds(formData);
  const selectedGroupIds: string[] = [];

  for (const value of rawGroupIds) {
    const parsed = groupIdSchema.safeParse(value);

    if (!parsed.success) {
      return {
        ok: false,
        message: "One or more selected groups are invalid.",
      };
    }

    selectedGroupIds.push(parsed.data);
  }

  const uniqueSelected = Array.from(new Set(selectedGroupIds)).sort();

  // Manager gate inside the action — page ManagerOnlyGate is not enough.
  const access = await requireClubManager();
  // Server-derived club only — never accept a client club_id.
  const clubId = access.clubId;

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const supabase = getMembersAdminClient();
  const { data: member, error: memberError } = await supabase
    .from("members")
    .select("id")
    .eq("id", parsedMemberId.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (memberError) {
    console.error("[member-group-assignments] member lookup failed", {
      memberId: parsedMemberId.data,
      clubId,
      code: memberError.code,
    });
    return {
      ok: false,
      message: safeErrorMessage("Unable to verify the member."),
    };
  }

  if (!member) {
    return { ok: false, message: "Member not found." };
  }

  const { data: clubGroups, error: clubGroupsError } = await supabase
    .from("groups")
    .select("id")
    .eq("club_id", clubId);

  if (clubGroupsError) {
    console.error("[member-group-assignments] club groups load failed", {
      memberId: parsedMemberId.data,
      clubId,
      code: clubGroupsError.code,
    });
    return {
      ok: false,
      message: safeErrorMessage("Unable to load club groups."),
    };
  }

  const validClubGroupIds = new Set((clubGroups ?? []).map((group) => group.id));

  for (const groupId of uniqueSelected) {
    if (!validClubGroupIds.has(groupId)) {
      return {
        ok: false,
        message: "One or more selected groups are not available for this club.",
      };
    }
  }

  const { data: existingRows, error: existingError } = await supabase
    .from("members_groups")
    .select("group_id")
    .eq("member_id", parsedMemberId.data);

  if (existingError) {
    console.error("[member-group-assignments] existing assignments load failed", {
      memberId: parsedMemberId.data,
      clubId,
      code: existingError.code,
    });
    return {
      ok: false,
      message: safeErrorMessage("Unable to load current group assignments."),
    };
  }

  const existingGroupIds = Array.from(
    new Set(
      (existingRows ?? [])
        .map((row) => row.group_id)
        .filter((groupId): groupId is string => Boolean(groupId) && validClubGroupIds.has(groupId))
    )
  ).sort();

  const existingSet = new Set(existingGroupIds);
  const selectedSet = new Set(uniqueSelected);

  const additions = uniqueSelected.filter((groupId) => !existingSet.has(groupId));
  const removals = existingGroupIds.filter((groupId) => !selectedSet.has(groupId));

  if (additions.length > 0) {
    const { error: insertError } = await supabase.from("members_groups").insert(
      additions.map((groupId) => ({
        member_id: parsedMemberId.data,
        group_id: groupId,
      }))
    );

    if (insertError) {
      // Unique violation on retry of an already-applied addition is acceptable.
      if (insertError.code !== "23505") {
        console.error("[member-group-assignments] insert failed", {
          memberId: parsedMemberId.data,
          clubId,
          code: insertError.code,
          additionCount: additions.length,
        });
        return {
          ok: false,
          message: safeErrorMessage("Unable to add the selected group assignments."),
        };
      }
    }
  }

  if (removals.length > 0) {
    const { error: deleteError } = await supabase
      .from("members_groups")
      .delete()
      .eq("member_id", parsedMemberId.data)
      .in("group_id", removals);

    if (deleteError) {
      console.error("[member-group-assignments] delete failed after inserts", {
        memberId: parsedMemberId.data,
        clubId,
        code: deleteError.code,
        removalCount: removals.length,
      });

      revalidatePath("/dashboard/members");
      revalidatePath(`/dashboard/members/${parsedMemberId.data}`);
      revalidatePath(`/dashboard/members/${parsedMemberId.data}/edit`);

      return {
        ok: false,
        message:
          "Some groups were added, but removing previous assignments failed. Refresh and try again.",
        selectedGroupIds: Array.from(new Set([...existingGroupIds, ...additions])).sort(),
      };
    }
  }

  revalidatePath("/dashboard/members");
  revalidatePath(`/dashboard/members/${parsedMemberId.data}`);
  revalidatePath(`/dashboard/members/${parsedMemberId.data}/edit`);

  return {
    ok: true,
    message: "Group assignments saved.",
    selectedGroupIds: uniqueSelected,
  };
}
