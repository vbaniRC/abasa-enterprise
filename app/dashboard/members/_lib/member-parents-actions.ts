"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  decideParentMutation,
  parentMutationMessage,
  readParentManagementWritesEnabled,
} from "@/app/dashboard/parents/_lib/parent-management-gate";
import {
  activeParentLimitReached,
  isFailure,
  linkDuplicateDecision,
  parseParentRelation,
} from "@/app/dashboard/parents/_lib/parent-input";
import { probeParentsClubSchemaLive } from "@/app/dashboard/parents/_lib/parent-schema";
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

  const schemaReady = await probeParentsClubSchemaLive();
  const parentSelect = schemaReady
    ? "parent_id, relation, parents(id, club_id, first_name, last_name, email, phone)"
    : "parent_id, relation, parents(id, first_name, last_name, email, phone)";
  const { data, error } = await supabase
    .from("members_parents")
    .select(parentSelect)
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
          club_id?: string | null;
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

    if (schemaReady && parent.club_id !== access.clubId) {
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

async function rejectIfParentWritesClosed(
  clubId: string | null
): Promise<MemberActionResult | null> {
  const decision = decideParentMutation({
    authenticated: true,
    authorised: true,
    clubId,
    writesEnabled: readParentManagementWritesEnabled(),
    schemaReady: await probeParentsClubSchemaLive(),
  });

  if (isFailure(decision)) {
    return { ok: false, message: parentMutationMessage(decision.block) };
  }

  return null;
}

/**
 * Unlink a parent from a club-scoped member after verifying membership.
 * Removes the relationship only. The parent contact stays.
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

  const closed = await rejectIfParentWritesClosed(access.clubId);

  if (closed) {
    return closed;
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

  const { data: parent } = await supabase
    .from("parents")
    .select("id, club_id")
    .eq("id", parsedParentId.data)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (!parent) {
    return { ok: false, message: "Parent not found." };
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
  revalidatePath("/dashboard/parents");
  revalidatePath(`/dashboard/parents/${parsedParentId.data}`);
  revalidatePath(`/dashboard/parents/${parsedParentId.data}/children`);

  return { ok: true, message: "Parent unlinked." };
}

/**
 * Link an existing parent contact to a member in the manager's club.
 * The parent must already have this club's club_id. Does not create parents.
 */
export async function linkMemberParent(
  memberId: number | string,
  parentId: number | string,
  relation: unknown = "parent"
): Promise<MemberActionResult> {
  const parsedMemberId = memberIdSchema.safeParse(memberId);
  const parsedParentId = parentIdSchema.safeParse(parentId);

  if (!parsedMemberId.success || !parsedParentId.success) {
    return { ok: false, message: "Invalid member or parent ID." };
  }

  const parsedRelation = parseParentRelation(relation);

  if (!parsedRelation) {
    return { ok: false, message: "Choose Parent, Guardian, or Other contact." };
  }

  const access = await requireClubManager();

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const closed = await rejectIfParentWritesClosed(access.clubId);

  if (closed) {
    return closed;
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

  const { data: parent, error: parentError } = await supabase
    .from("parents")
    .select("id, club_id")
    .eq("id", parsedParentId.data)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (parentError) {
    console.error("[member-parents] parent lookup failed", {
      memberId: parsedMemberId.data,
      parentId: parsedParentId.data,
      code: parentError.code,
    });
    return { ok: false, message: "Unable to verify parent for this club." };
  }

  if (!parent || parent.club_id !== access.clubId) {
    return { ok: false, message: "Parent not found." };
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
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify existing link." };
  }

  if (linkDuplicateDecision(Boolean(existing)) === "already_linked") {
    return { ok: true, message: "This parent is already linked to this member." };
  }

  const { count, error: countError } = await supabase
    .from("members_parents")
    .select("parent_id", { count: "exact", head: true })
    .eq("member_id", parsedMemberId.data);

  if (countError) {
    return { ok: false, message: "Unable to verify existing parent links." };
  }

  if (activeParentLimitReached(count ?? 0)) {
    return {
      ok: false,
      message: "This child already has the maximum number of active parents.",
    };
  }

  const { error: insertError } = await supabase.from("members_parents").insert({
    member_id: parsedMemberId.data,
    parent_id: parsedParentId.data,
    relation: parsedRelation,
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
  revalidatePath("/dashboard/parents");
  revalidatePath(`/dashboard/parents/${parsedParentId.data}`);
  revalidatePath(`/dashboard/parents/${parsedParentId.data}/children`);

  return { ok: true, message: "Parent linked." };
}

export async function changeMemberParentRelation(
  memberId: number | string,
  parentId: number | string,
  relation: unknown
): Promise<MemberActionResult> {
  const parsedMemberId = memberIdSchema.safeParse(memberId);
  const parsedParentId = parentIdSchema.safeParse(parentId);
  const parsedRelation = parseParentRelation(relation);

  if (!parsedMemberId.success || !parsedParentId.success) {
    return { ok: false, message: "Invalid member or parent ID." };
  }

  if (!parsedRelation) {
    return { ok: false, message: "Choose a valid relationship." };
  }

  const access = await requireClubManager();

  if (!access.clubId) {
    return { ok: false, message: "Club not found." };
  }

  const closed = await rejectIfParentWritesClosed(access.clubId);

  if (closed) {
    return closed;
  }

  const supabase = getMembersAdminClient();
  const lookup = await requireClubScopedMember(
    supabase,
    parsedMemberId.data,
    access.clubId
  );

  if (lookup.status !== "ok") {
    return { ok: false, message: "Member not found." };
  }

  const { data: parent } = await supabase
    .from("parents")
    .select("id, club_id")
    .eq("id", parsedParentId.data)
    .eq("club_id", access.clubId)
    .maybeSingle();

  if (!parent) {
    return { ok: false, message: "Parent not found." };
  }

  const { data, error } = await supabase
    .from("members_parents")
    .update({ relation: parsedRelation })
    .eq("member_id", parsedMemberId.data)
    .eq("parent_id", parsedParentId.data)
    .select("parent_id")
    .maybeSingle();

  if (error || !data) {
    console.error("[member-parents] relation change failed", {
      code: error?.code,
    });
    return { ok: false, message: "Unable to change relationship." };
  }

  revalidatePath(`/dashboard/members/${parsedMemberId.data}/parents`);
  revalidatePath(`/dashboard/members/${parsedMemberId.data}`);
  revalidatePath(`/dashboard/parents/${parsedParentId.data}`);

  return { ok: true, message: "Relationship updated." };
}
