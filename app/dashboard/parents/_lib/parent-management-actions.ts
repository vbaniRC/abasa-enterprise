"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import type { MemberActionResult } from "@/app/dashboard/members/_lib/types";

import {
  decideCreateAndLink,
  decideParentMutation,
  parentMutationMessage,
  PARENT_MANAGEMENT_PREPARED_MESSAGE,
  readParentManagementWritesEnabled,
} from "./parent-management-gate";
import {
  isFailure,
  parentsVisibleToClub,
  parentSearchOrFilter,
  parseParentContact,
  parseParentRelation,
  type ParentDirectoryRow,
} from "./parent-input";
import { probeParentsClubSchemaLive } from "./parent-schema";

export type ParentManagementStatus = {
  schemaReady: boolean;
  canWrite: boolean;
  canSearch: boolean;
  canCreate: false;
};

export type ParentSearchResult =
  | { ok: true; parents: ParentDirectoryRow[] }
  | { ok: false; message: string };

export type LinkedMemberRecord = {
  memberId: number;
  firstName: string;
  lastName: string;
  relation: string | null;
};

export type ClubParentRecord = {
  id: number;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  linkedMembers: LinkedMemberRecord[];
};

const PARENT_ID_MAX = 2_147_483_647;

function parseParentId(value: number | string) {
  const parsed = typeof value === "number" ? value : Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > PARENT_ID_MAX) {
    return null;
  }

  return parsed;
}

function revalidateParent(parentId: number, memberIds: number[] = []) {
  revalidatePath("/dashboard/parents");
  revalidatePath(`/dashboard/parents/${parentId}`);
  revalidatePath(`/dashboard/parents/${parentId}/children`);

  for (const memberId of memberIds) {
    revalidatePath(`/dashboard/members/${memberId}`);
    revalidatePath(`/dashboard/members/${memberId}/parents`);
  }
}

async function linkedMemberIdsInClub(
  supabase: ReturnType<typeof getMembersAdminClient>,
  clubId: string,
  parentId: number
) {
  const { data: links, error } = await supabase
    .from("members_parents")
    .select("member_id")
    .eq("parent_id", parentId);

  if (error || !links || links.length === 0) {
    return [];
  }

  const memberIds = Array.from(new Set(links.map((link) => link.member_id)));
  const { data: members, error: memberError } = await supabase
    .from("members")
    .select("id")
    .eq("club_id", clubId)
    .in("id", memberIds);

  if (memberError || !members) {
    return [];
  }

  return members.map((member) => member.id);
}

async function managerClub() {
  const access = await requireClubManager();

  return access.clubId;
}

export async function getParentManagementStatus(): Promise<ParentManagementStatus> {
  await requireClubManager();
  const schemaReady = await probeParentsClubSchemaLive();
  const writesEnabled = readParentManagementWritesEnabled();

  return {
    schemaReady,
    canWrite: writesEnabled && schemaReady,
    canSearch: schemaReady,
    canCreate: false,
  };
}

async function rejectClosedWrites(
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

export async function searchClubParents(
  rawQuery: string,
  options?: { allowEmpty?: boolean }
): Promise<ParentSearchResult> {
  const clubId = await managerClub();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const schemaReady = await probeParentsClubSchemaLive();

  if (!schemaReady) {
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  const term = typeof rawQuery === "string" ? rawQuery : "";
  const filter = parentSearchOrFilter(term);

  if (!filter && term.trim()) {
    return { ok: true, parents: [] };
  }

  if (!filter && !options?.allowEmpty) {
    return { ok: true, parents: [] };
  }

  const supabase = getMembersAdminClient();
  let query = supabase
    .from("parents")
    .select("id, club_id, first_name, last_name, email, phone")
    .eq("club_id", clubId)
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .limit(50);

  if (filter) {
    query = query.or(filter);
  }

  const { data, error } = await query;

  if (error) {
    console.error("[parents] club search failed", { code: error.code });
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  const visible = parentsVisibleToClub(
    (data ?? []).map((row) => ({
      id: row.id,
      clubId: row.club_id,
      firstName: row.first_name,
      lastName: row.last_name,
      email: row.email,
      phone: row.phone,
    })),
    clubId
  );

  return { ok: true, parents: visible };
}

async function linkedMembersForParents(clubId: string, parentIds: number[]) {
  const counts = new Map<number, number>();

  if (parentIds.length === 0) {
    return counts;
  }

  const supabase = getMembersAdminClient();
  const { data: links, error } = await supabase
    .from("members_parents")
    .select("parent_id, member_id")
    .in("parent_id", parentIds);

  if (error) {
    console.error("[parents] link counts failed", { code: error.code });
    return null;
  }

  if (!links || links.length === 0) {
    return counts;
  }

  const memberIds = Array.from(new Set(links.map((link) => link.member_id)));
  const { data: members, error: memberError } = await supabase
    .from("members")
    .select("id")
    .eq("club_id", clubId)
    .in("id", memberIds);

  if (memberError || !members) {
    console.error("[parents] link count members failed", {
      code: memberError?.code,
    });
    return null;
  }

  const clubMemberIds = new Set(members.map((member) => member.id));

  for (const link of links) {
    if (!clubMemberIds.has(link.member_id)) {
      continue;
    }

    counts.set(link.parent_id, (counts.get(link.parent_id) ?? 0) + 1);
  }

  return counts;
}

export async function listClubParentDirectory(
  rawQuery = ""
): Promise<
  | { ok: true; parents: Array<ParentDirectoryRow & { linkedMemberCount: number }> }
  | { ok: false; message: string }
> {
  const found = await searchClubParents(rawQuery, { allowEmpty: true });

  if (isFailure(found)) {
    return { ok: false, message: found.message };
  }

  const clubId = await managerClub();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const counts = await linkedMembersForParents(
    clubId,
    found.parents.map((parent) => parent.id)
  );

  if (!counts) {
    return { ok: false, message: "Unable to load linked members." };
  }

  return {
    ok: true,
    parents: found.parents.map((parent) => ({
      ...parent,
      linkedMemberCount: counts.get(parent.id) ?? 0,
    })),
  };
}

export async function getClubParent(
  parentId: number | string
): Promise<{ ok: true; parent: ClubParentRecord } | { ok: false; message: string }> {
  const clubId = await managerClub();
  const parsedId = parseParentId(parentId);

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  if (!parsedId) {
    return { ok: false, message: "Parent not found." };
  }

  const schemaReady = await probeParentsClubSchemaLive();

  if (!schemaReady) {
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  const supabase = getMembersAdminClient();
  const { data, error } = await supabase
    .from("parents")
    .select("id, club_id, first_name, last_name, email, phone")
    .eq("id", parsedId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    console.error("[parents] parent load failed", { code: error.code });
    return { ok: false, message: "Unable to load parent." };
  }

  if (!data || data.club_id !== clubId) {
    return { ok: false, message: "Parent not found." };
  }

  const { data: links, error: linkError } = await supabase
    .from("members_parents")
    .select("member_id, relation")
    .eq("parent_id", parsedId);

  if (linkError) {
    console.error("[parents] linked members failed", { code: linkError.code });
    return { ok: false, message: "Unable to load linked members." };
  }

  const memberIds = Array.from(new Set((links ?? []).map((link) => link.member_id)));
  const { data: members, error: memberError } =
    memberIds.length === 0
      ? { data: [], error: null }
      : await supabase
          .from("members")
          .select("id, first_name, last_name")
          .eq("club_id", clubId)
          .in("id", memberIds);

  if (memberError) {
    console.error("[parents] member names failed", { code: memberError.code });
    return { ok: false, message: "Unable to load linked members." };
  }

  const membersById = new Map(
    (members ?? []).map((member) => [member.id, member])
  );
  const linkedMembers: LinkedMemberRecord[] = [];

  for (const link of links ?? []) {
    const member = membersById.get(link.member_id);

    if (!member) {
      continue;
    }

    linkedMembers.push({
      memberId: member.id,
      firstName: member.first_name,
      lastName: member.last_name,
      relation: link.relation,
    });
  }

  return {
    ok: true,
    parent: {
      id: data.id,
      firstName: data.first_name,
      lastName: data.last_name,
      email: data.email,
      phone: data.phone,
      linkedMembers,
    },
  };
}

export async function updateParentContact(input: {
  parentId: number | string;
  firstName: unknown;
  lastName: unknown;
  email?: unknown;
  phone?: unknown;
  clientClubId?: unknown;
}): Promise<MemberActionResult> {
  const clubId = await managerClub();
  const closed = await rejectClosedWrites(clubId);

  if (closed) {
    return closed;
  }

  const parsedId = parseParentId(input.parentId);
  const contact = parseParentContact(input, clubId ?? "");

  if (!parsedId) {
    return { ok: false, message: "Parent not found." };
  }

  if (isFailure(contact)) {
    return { ok: false, message: contact.message };
  }

  const supabase = getMembersAdminClient();
  const patch: {
    first_name: string;
    last_name: string;
    email: string | null;
    phone: string | null;
  } = {
    first_name: contact.contact.firstName,
    last_name: contact.contact.lastName,
    email: contact.contact.email,
    phone: contact.contact.phone,
  };
  const { data, error } = await supabase
    .from("parents")
    .update(patch)
    .eq("id", parsedId)
    .eq("club_id", contact.contact.clubId)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("[parents] update failed", { code: error.code });
    return { ok: false, message: "Unable to update parent." };
  }

  if (!data) {
    return { ok: false, message: "Parent not found." };
  }

  const linkedMemberIds = await linkedMemberIdsInClub(
    supabase,
    contact.contact.clubId,
    parsedId
  );
  revalidateParent(parsedId, linkedMemberIds);

  return { ok: true, message: "Parent updated." };
}

export async function createParentAndLink(input: {
  memberId: number | string;
  firstName: unknown;
  lastName: unknown;
  email?: unknown;
  phone?: unknown;
  relation?: unknown;
  clientClubId?: unknown;
}): Promise<MemberActionResult> {
  const clubId = await managerClub();
  const closed = await rejectClosedWrites(clubId);

  if (closed) {
    return closed;
  }

  const memberId =
    typeof input.memberId === "number" ? input.memberId : Number(input.memberId);
  const contact = parseParentContact(input, clubId ?? "");
  const relation = parseParentRelation(input.relation);

  if (!Number.isInteger(memberId) || memberId <= 0) {
    return { ok: false, message: "Member not found." };
  }

  if (isFailure(contact)) {
    return { ok: false, message: contact.message };
  }

  if (contact.contact.clubId !== clubId) {
    return { ok: false, message: "Club is taken from your session." };
  }

  if (!relation) {
    return { ok: false, message: "Choose Parent, Guardian, or Other contact." };
  }

  const blocked = decideCreateAndLink();

  return { ok: false, message: parentMutationMessage(blocked.block) };
}
