"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import type { MemberActionResult } from "@/app/dashboard/members/_lib/types";

const memberIdSchema = z.coerce.number().int().positive();
const parentIdSchema = z.coerce.number().int().positive();

export type LinkedParentRecord = {
  parentId: number;
  relation: string | null;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
};

export type MemberParentsListResult =
  | {
      ok: true;
      member: {
        id: number;
        firstName: string;
        lastName: string;
      };
      parents: LinkedParentRecord[];
    }
  | {
      ok: false;
      message: string;
    };

type AdminClient = ReturnType<typeof getMembersAdminClient>;

type ClubMemberRow = { id: number; first_name: string; last_name: string };

type ClubMemberLookup =
  | { status: "ok"; member: ClubMemberRow }
  | { status: "missing" }
  | { status: "error" };

async function requireClubScopedMember(
  supabase: AdminClient,
  memberId: number,
  clubId: string
): Promise<ClubMemberLookup> {
  const { data, error } = await supabase
    .from("members")
    .select("id, first_name, last_name, club_id")
    .eq("id", memberId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    console.error("[member-parents] member lookup failed", {
      memberId,
      clubId,
      code: error.code,
    });
    return { status: "error" };
  }

  if (!data) {
    return { status: "missing" };
  }

  return { status: "ok", member: data };
}

/**
 * List parents linked to a club member via members_parents.
 * Join-scoped: member must belong to the caller's club. Does not require parents.club_id.
 */
export async function listMemberParents(
  memberId: number | string
): Promise<MemberParentsListResult> {
  const parsedMemberId = memberIdSchema.safeParse(memberId);

  if (!parsedMemberId.success) {
    return { ok: false, message: "Invalid member ID." };
  }

  const access = await requireClubManager();

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const supabase = getMembersAdminClient();
  const lookup = await requireClubScopedMember(
    supabase,
    parsedMemberId.data,
    access.clubId
  );

  if (lookup.status === "error") {
    return { ok: false, message: "Unable to load member." };
  }

  if (lookup.status === "missing") {
    return { ok: false, message: "Member not found." };
  }

  const member = lookup.member;

  const { data, error } = await supabase
    .from("members_parents")
    .select("parent_id, relation, parents(id, first_name, last_name, email, phone)")
    .eq("member_id", parsedMemberId.data);

  if (error) {
    console.error("[member-parents] list failed", {
      memberId: parsedMemberId.data,
      clubId: access.clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to load linked parents." };
  }

  const parents: LinkedParentRecord[] = [];

  for (const row of data ?? []) {
    const parent = row.parents as
      | {
          id: number;
          first_name: string;
          last_name: string;
          email: string | null;
          phone: string | null;
        }
      | null
      | undefined;

    if (!parent) {
      continue;
    }

    parents.push({
      parentId: row.parent_id,
      relation: row.relation,
      firstName: parent.first_name,
      lastName: parent.last_name,
      email: parent.email,
      phone: parent.phone,
    });
  }

  return {
    ok: true,
    member: {
      id: member.id,
      firstName: member.first_name,
      lastName: member.last_name,
    },
    parents,
  };
}

/**
 * Unlink a parent from a club-scoped member after verifying membership.
 */
export async function unlinkMemberParent(
  memberId: number | string,
  parentId: number | string
): Promise<MemberActionResult> {
  const parsedMemberId = memberIdSchema.safeParse(memberId);
  const parsedParentId = parentIdSchema.safeParse(parentId);

  if (!parsedMemberId.success || !parsedParentId.success) {
    return { ok: false, message: "Invalid member or parent ID." };
  }

  const access = await requireClubManager();

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const supabase = getMembersAdminClient();
  const lookup = await requireClubScopedMember(
    supabase,
    parsedMemberId.data,
    access.clubId
  );

  if (lookup.status === "error") {
    return { ok: false, message: "Unable to load member." };
  }

  if (lookup.status === "missing") {
    return { ok: false, message: "Member not found." };
  }

  const { error } = await supabase
    .from("members_parents")
    .delete()
    .eq("member_id", parsedMemberId.data)
    .eq("parent_id", parsedParentId.data);

  if (error) {
    console.error("[member-parents] unlink failed", {
      memberId: parsedMemberId.data,
      parentId: parsedParentId.data,
      clubId: access.clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to unlink parent." };
  }

  revalidatePath(`/dashboard/members/${parsedMemberId.data}/parents`);
  revalidatePath(`/dashboard/members/${parsedMemberId.data}`);

  return { ok: true, message: "Parent unlinked." };
}

/**
 * Link an existing parent to a club member only when that parent is already
 * linked to at least one member in the same club (join-scoped reuse).
 * Does not create parents or perform global parent search.
 */
export async function linkMemberParent(
  memberId: number | string,
  parentId: number | string,
  relation = "parent"
): Promise<MemberActionResult> {
  const parsedMemberId = memberIdSchema.safeParse(memberId);
  const parsedParentId = parentIdSchema.safeParse(parentId);

  if (!parsedMemberId.success || !parsedParentId.success) {
    return { ok: false, message: "Invalid member or parent ID." };
  }

  const access = await requireClubManager();

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const supabase = getMembersAdminClient();
  const lookup = await requireClubScopedMember(
    supabase,
    parsedMemberId.data,
    access.clubId
  );

  if (lookup.status === "error") {
    return { ok: false, message: "Unable to load member." };
  }

  if (lookup.status === "missing") {
    return { ok: false, message: "Member not found." };
  }

  // Parent must already be linked to some member in this club (join tenancy).
  const { data: parentLinks, error: parentLinksError } = await supabase
    .from("members_parents")
    .select("member_id")
    .eq("parent_id", parsedParentId.data);

  if (parentLinksError) {
    console.error("[member-parents] parent links load failed", {
      memberId: parsedMemberId.data,
      parentId: parsedParentId.data,
      clubId: access.clubId,
      code: parentLinksError.code,
    });
    return { ok: false, message: "Unable to verify parent for this club." };
  }

  const linkedMemberIds = Array.from(
    new Set((parentLinks ?? []).map((row) => row.member_id))
  );

  if (linkedMemberIds.length === 0) {
    return {
      ok: false,
      message:
        "Parent is not linked to any member in this club. Global parent search and create are blocked pending tenancy.",
    };
  }

  const { data: clubMemberHit, error: clubMemberError } = await supabase
    .from("members")
    .select("id")
    .eq("club_id", access.clubId)
    .in("id", linkedMemberIds)
    .limit(1);

  if (clubMemberError) {
    console.error("[member-parents] club parent check failed", {
      memberId: parsedMemberId.data,
      parentId: parsedParentId.data,
      clubId: access.clubId,
      code: clubMemberError.code,
    });
    return { ok: false, message: "Unable to verify parent for this club." };
  }

  if (!clubMemberHit || clubMemberHit.length === 0) {
    return {
      ok: false,
      message:
        "Parent is not linked to any member in this club. Global parent search and create are blocked pending tenancy.",
    };
  }

  const { data: existing, error: existingError } = await supabase
    .from("members_parents")
    .select("parent_id")
    .eq("member_id", parsedMemberId.data)
    .eq("parent_id", parsedParentId.data)
    .maybeSingle();

  if (existingError) {
    console.error("[member-parents] existing link check failed", {
      memberId: parsedMemberId.data,
      parentId: parsedParentId.data,
      clubId: access.clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify existing link." };
  }

  if (existing) {
    return { ok: true, message: "Parent is already linked." };
  }

  const { error: insertError } = await supabase.from("members_parents").insert({
    member_id: parsedMemberId.data,
    parent_id: parsedParentId.data,
    relation: relation.trim() || "parent",
  });

  if (insertError) {
    console.error("[member-parents] link failed", {
      memberId: parsedMemberId.data,
      parentId: parsedParentId.data,
      clubId: access.clubId,
      code: insertError.code,
    });
    return { ok: false, message: "Unable to link parent." };
  }

  revalidatePath(`/dashboard/members/${parsedMemberId.data}/parents`);
  revalidatePath(`/dashboard/members/${parsedMemberId.data}`);

  return { ok: true, message: "Parent linked." };
}
