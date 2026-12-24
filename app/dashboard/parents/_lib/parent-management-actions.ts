"use server";

import { revalidatePath } from "next/cache";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import { getMembersAdminClient } from "@/app/dashboard/members/_lib/server";
import type { MemberActionResult } from "@/app/dashboard/members/_lib/types";

import {
  decideCreateAndLink,
  decideParentMutation,
  parentMutationMessage,
  PARENT_CREATION_UNAVAILABLE_MESSAGE,
  PARENT_MANAGEMENT_PREPARED_MESSAGE,
  readParentManagementWritesEnabled,
} from "./parent-management-gate";
import {
  decideParentCreateDuplicates,
  matchParentCreateDuplicates,
  sharedPhoneConfirmationAccepted,
  type ParentCreateCandidate,
  type ParentCreateDuplicateKind,
} from "./parent-create-duplicates";
import {
  activeParentLimitReached,
  isFailure,
  PARENT_DELETE_LINKED_MESSAGE,
  decideParentDeletion,
  memberMatchesDirectoryFilter,
  parentMatchesDirectorySearch,
  parentsVisibleToClub,
  parentSearchOrFilter,
  parseParentContact,
  parseParentRelation,
  parentRelationLabel,
  type ParentDirectoryRow,
} from "./parent-input";
import {
  buildParentsExportWorkbook,
  parentExportName,
  parentsDirectoryFilterLabel,
  parentsExportDate,
  parentsExportFilename,
} from "./parents-export";
import {
  formatParentsLinkedChildren,
  formatParentsLinkedRelationships,
  parseParentsExportColumns,
  type ParentsPrintRow,
} from "./parents-print-columns";
import {
  probeParentCreateRpcLive,
  probeParentImportDuplicateGuardLive,
  probeParentImportSchemaLive,
  probeParentsClubSchemaLive,
} from "./parent-schema";

export type ParentManagementStatus = {
  schemaReady: boolean;
  canWrite: boolean;
  canSearch: boolean;
  canCreate: boolean;
  canImport: boolean;
};

const DIRECTORY_PAGE_SIZE = 10;
const EXPORT_PAGE_SIZE = 500;
const QUERY_PAGE_SIZE = 1000;
const IN_FILTER_CHUNK = 100;

type QueryError = { code?: string } | null;

async function loadPagedRows<T>(
  run: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: QueryError }>
): Promise<T[] | "error"> {
  const rows: T[] = [];

  for (let from = 0; ; from += QUERY_PAGE_SIZE) {
    const { data, error } = await run(from, from + QUERY_PAGE_SIZE - 1);

    if (error) {
      return "error";
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length < QUERY_PAGE_SIZE) {
      break;
    }
  }

  return rows;
}

function chunkIds(ids: number[], size = IN_FILTER_CHUNK) {
  const chunks: number[][] = [];

  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }

  return chunks;
}

export type ParentCreateActionResult = MemberActionResult & {
  parentId?: number;
  existingParentId?: number;
  duplicateKind?: Exclude<ParentCreateDuplicateKind, "new">;
  candidates?: ParentCreateCandidate[];
};

export type ParentsExportPayload = {
  clubName: string;
  search: string;
  exportedOn: string;
  rows: ParentsPrintRow[];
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
  relationshipCount: number;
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
  const rpcReady = schemaReady ? await probeParentCreateRpcLive() : false;
  const importReady = schemaReady
    ? (await probeParentImportSchemaLive()) && (await probeParentImportDuplicateGuardLive())
    : false;

  return {
    schemaReady,
    canWrite: writesEnabled && schemaReady,
    canSearch: schemaReady,
    canCreate: writesEnabled && schemaReady && rpcReady,
    canImport: writesEnabled && schemaReady && importReady,
  };
}

async function rejectClosedWrites(
  clubId: string | null,
  options?: { creation?: boolean }
): Promise<MemberActionResult | null> {
  const decision = decideParentMutation({
    authenticated: true,
    authorised: true,
    clubId,
    writesEnabled: readParentManagementWritesEnabled(),
    schemaReady: await probeParentsClubSchemaLive(),
  });

  if (isFailure(decision)) {
    if (
      options?.creation &&
      (decision.block === "writes_disabled" || decision.block === "schema")
    ) {
      return { ok: false, message: PARENT_CREATION_UNAVAILABLE_MESSAGE };
    }

    return { ok: false, message: parentMutationMessage(decision.block) };
  }

  return null;
}

async function loadClubParentCandidates(
  supabase: ReturnType<typeof getMembersAdminClient>,
  clubId: string
): Promise<ParentCreateCandidate[] | "error"> {
  const rows = await loadPagedRows<{
    id: number;
    club_id: string;
    first_name: string;
    last_name: string;
    email: string | null;
    phone: string | null;
  }>((from, to) =>
    supabase
      .from("parents")
      .select("id, club_id, first_name, last_name, email, phone")
      .eq("club_id", clubId)
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (rows === "error") {
    console.error("[parents] duplicate candidate load failed");
    return "error";
  }

  return parentsVisibleToClub(
    rows.map((row) => ({
      id: row.id,
      clubId: row.club_id,
      firstName: row.first_name,
      lastName: row.last_name,
      email: row.email,
      phone: row.phone,
    })),
    clubId
  ).map((row) => ({
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    phone: row.phone,
  }));
}

async function rejectDuplicateCreate(
  supabase: ReturnType<typeof getMembersAdminClient>,
  clubId: string,
  email: string | null,
  phone: string | null,
  sharedPhoneConfirmed: unknown,
  sharedPhoneConfirmedPhone: unknown,
  excludeParentId?: number
): Promise<ParentCreateActionResult | null> {
  const loaded = await loadClubParentCandidates(supabase, clubId);

  if (loaded === "error") {
    return { ok: false, message: "Unable to verify existing parent contacts." };
  }

  const candidates =
    excludeParentId == null
      ? loaded
      : loaded.filter((candidate) => candidate.id !== excludeParentId);

  const decision = decideParentCreateDuplicates({
    match: matchParentCreateDuplicates({ email, phone }, candidates),
    sharedPhoneConfirmed: sharedPhoneConfirmationAccepted({
      phone,
      sharedPhoneConfirmed,
      sharedPhoneConfirmedPhone,
    }),
  });

  if (isFailure(decision)) {
    return {
      ok: false,
      message: decision.message,
      existingParentId: decision.existingParentId,
      duplicateKind: decision.kind,
      candidates: decision.candidates,
    };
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

async function loadClubDirectoryParents(
  supabase: ReturnType<typeof getMembersAdminClient>,
  clubId: string
) {
  const rows = await loadPagedRows<{
    id: number;
    club_id: string;
    first_name: string;
    last_name: string;
    email: string | null;
    phone: string | null;
  }>((from, to) =>
    supabase
      .from("parents")
      .select("id, club_id, first_name, last_name, email, phone")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (rows === "error") {
    return "error" as const;
  }

  return parentsVisibleToClub(
    rows.map((row) => ({
      id: row.id,
      clubId: row.club_id,
      firstName: row.first_name,
      lastName: row.last_name,
      email: row.email,
      phone: row.phone,
    })),
    clubId
  );
}

async function linkedDirectoryMembers(
  clubId: string,
  parentIds: number[]
): Promise<Map<number, LinkedMemberRecord[]> | null> {
  const grouped = new Map<number, LinkedMemberRecord[]>();

  if (parentIds.length === 0) {
    return grouped;
  }

  const supabase = getMembersAdminClient();
  const links: Array<{ parent_id: number; member_id: number; relation: string | null }> = [];

  for (const parentChunk of chunkIds(parentIds)) {
    const page = await loadPagedRows<{
      parent_id: number;
      member_id: number;
      relation: string | null;
    }>((from, to) =>
      supabase
        .from("members_parents")
        .select("parent_id, member_id, relation")
        .in("parent_id", parentChunk)
        .order("parent_id", { ascending: true })
        .order("member_id", { ascending: true })
        .range(from, to)
    );

    if (page === "error") {
      console.error("[parents] directory links failed");
      return null;
    }

    links.push(...page);
  }

  const memberIds = Array.from(new Set(links.map((link) => link.member_id)));
  const members: Array<{ id: number; first_name: string; last_name: string }> = [];

  for (const memberChunk of chunkIds(memberIds)) {
    const page = await loadPagedRows<{
      id: number;
      first_name: string;
      last_name: string;
    }>((from, to) =>
      supabase
        .from("members")
        .select("id, first_name, last_name")
        .eq("club_id", clubId)
        .in("id", memberChunk)
        .order("id", { ascending: true })
        .range(from, to)
    );

    if (page === "error") {
      console.error("[parents] directory member names failed");
      return null;
    }

    members.push(...page);
  }

  const membersById = new Map(members.map((member) => [member.id, member]));

  for (const link of links) {
    const member = membersById.get(link.member_id);
    if (!member) continue;
    const current = grouped.get(link.parent_id) ?? [];
    current.push({
      memberId: member.id,
      firstName: member.first_name,
      lastName: member.last_name,
      relation: link.relation,
    });
    grouped.set(link.parent_id, current);
  }

  return grouped;
}

async function parentIdsLinkedToMemberFilter(
  clubId: string,
  rawMember: string
): Promise<Set<number> | "error" | null> {
  const term = rawMember.trim();
  if (!term) return null;

  const supabase = getMembersAdminClient();
  const members = await loadPagedRows<{
    id: number;
    first_name: string;
    last_name: string;
  }>((from, to) =>
    supabase
      .from("members")
      .select("id, first_name, last_name")
      .eq("club_id", clubId)
      .order("id", { ascending: true })
      .range(from, to)
  );

  if (members === "error") {
    console.error("[parents] member filter failed");
    return "error";
  }

  const memberIds = members
    .filter((member) =>
      memberMatchesDirectoryFilter(
        {
          id: member.id,
          firstName: member.first_name,
          lastName: member.last_name,
        },
        term
      )
    )
    .map((member) => member.id);

  if (memberIds.length === 0) {
    return new Set();
  }

  const parentIds = new Set<number>();

  for (const memberChunk of chunkIds(memberIds)) {
    const page = await loadPagedRows<{ parent_id: number }>((from, to) =>
      supabase
        .from("members_parents")
        .select("parent_id, member_id")
        .in("member_id", memberChunk)
        .order("parent_id", { ascending: true })
        .range(from, to)
    );

    if (page === "error") {
      console.error("[parents] member filter links failed");
      return "error";
    }

    for (const link of page) {
      parentIds.add(link.parent_id);
    }
  }

  return parentIds;
}

export async function listClubParentDirectory(
  rawQuery = "",
  rawPage: string | number = 1,
  rawMember = ""
): Promise<
  | {
      ok: true;
      parents: Array<
        ParentDirectoryRow & {
          linkedMemberCount: number;
          linkedMembers: string;
          relationships: string;
        }
      >;
      page: number;
      totalPages: number;
      totalCount: number;
    }
  | { ok: false; message: string }
> {
  const clubId = await managerClub();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const schemaReady = await probeParentsClubSchemaLive();

  if (!schemaReady) {
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  const term = typeof rawQuery === "string" ? rawQuery : "";
  const memberTerm = typeof rawMember === "string" ? rawMember : "";
  const pageNumber = Math.max(1, Number(rawPage) || 1);
  const supabase = getMembersAdminClient();
  const loaded = await loadClubDirectoryParents(supabase, clubId);

  if (loaded === "error") {
    console.error("[parents] directory failed");
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  let visible = loaded.filter((parent) => parentMatchesDirectorySearch(parent, term));
  const linkedFilter = await parentIdsLinkedToMemberFilter(clubId, memberTerm);

  if (linkedFilter === "error") {
    return { ok: false, message: "Unable to filter by linked member." };
  }

  if (linkedFilter) {
    visible = visible.filter((parent) => linkedFilter.has(parent.id));
  }

  const totalCount = visible.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / DIRECTORY_PAGE_SIZE));
  const safePage = Math.min(pageNumber, totalPages);
  const from = (safePage - 1) * DIRECTORY_PAGE_SIZE;
  const pageRows = visible.slice(from, from + DIRECTORY_PAGE_SIZE);
  const links = await linkedDirectoryMembers(
    clubId,
    pageRows.map((parent) => parent.id)
  );

  if (!links) {
    return { ok: false, message: "Unable to load linked members." };
  }

  return {
    ok: true,
    parents: pageRows.map((parent) => {
      const linked = links.get(parent.id) ?? [];
      return {
        ...parent,
        linkedMemberCount: linked.length,
        linkedMembers: linked
          .map((member) => `${member.firstName} ${member.lastName}`.trim())
          .filter(Boolean)
          .join("; "),
        relationships: Array.from(
          new Set(linked.map((member) => parentRelationLabel(member.relation)))
        ).join("; "),
      };
    }),
    page: safePage,
    totalPages,
    totalCount,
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
      relationshipCount: (links ?? []).length,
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
  sharedPhoneConfirmed?: unknown;
  sharedPhoneConfirmedPhone?: unknown;
}): Promise<ParentCreateActionResult> {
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
  const { data: current, error: currentError } = await supabase
    .from("parents")
    .select("id, club_id, email, phone")
    .eq("id", parsedId)
    .eq("club_id", contact.contact.clubId)
    .maybeSingle();

  if (currentError) {
    console.error("[parents] update lookup failed", { code: currentError.code });
    return { ok: false, message: "Unable to update parent." };
  }

  if (!current || current.club_id !== contact.contact.clubId) {
    return { ok: false, message: "Parent not found." };
  }

  const emailChanged =
    (current.email ?? null) !== contact.contact.email;
  const phoneChanged =
    (current.phone ?? null) !== contact.contact.phone;

  if (emailChanged || phoneChanged) {
    const duplicate = await rejectDuplicateCreate(
      supabase,
      contact.contact.clubId,
      emailChanged ? contact.contact.email : null,
      phoneChanged ? contact.contact.phone : null,
      input.sharedPhoneConfirmed,
      input.sharedPhoneConfirmedPhone,
      parsedId
    );

    if (duplicate) {
      return duplicate;
    }
  }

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

export async function deleteParentContact(input: {
  parentId: number | string;
  clientClubId?: unknown;
}): Promise<MemberActionResult> {
  const clubId = await managerClub();
  const closed = await rejectClosedWrites(clubId);

  if (closed) {
    return closed;
  }

  if (
    input.clientClubId != null &&
    String(input.clientClubId) !== "" &&
    String(input.clientClubId) !== clubId
  ) {
    return { ok: false, message: "Parent not found." };
  }

  const parsedId = parseParentId(input.parentId);

  if (!parsedId || !clubId) {
    return { ok: false, message: "Parent not found." };
  }

  const supabase = getMembersAdminClient();
  const { data: parent, error: parentError } = await supabase
    .from("parents")
    .select("id, club_id")
    .eq("id", parsedId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (parentError) {
    console.error("[parents] delete lookup failed", { code: parentError.code });
    return { ok: false, message: "Unable to delete parent." };
  }

  if (!parent || parent.club_id !== clubId) {
    return { ok: false, message: "Parent not found." };
  }

  const { data: links, error: linkError } = await supabase
    .from("members_parents")
    .select("member_id")
    .eq("parent_id", parsedId);

  if (linkError || !links) {
    console.error("[parents] delete relationship check failed", {
      code: linkError?.code,
    });
    return { ok: false, message: "Unable to inspect parent relationships." };
  }

  const decision = decideParentDeletion(links.length);

  if (!decision.ok) {
    return { ok: false, message: PARENT_DELETE_LINKED_MESSAGE };
  }

  const { data, error } = await supabase
    .from("parents")
    .delete()
    .eq("id", parsedId)
    .eq("club_id", clubId)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("[parents] delete failed", { code: error.code });
    return { ok: false, message: "Unable to delete parent." };
  }

  if (!data) {
    return { ok: false, message: "Parent not found." };
  }

  revalidateParent(parsedId);
  return { ok: true, message: "Parent deleted." };
}

export async function createParentAndLink(input: {
  memberId: number | string;
  firstName: unknown;
  lastName: unknown;
  email?: unknown;
  phone?: unknown;
  relation?: unknown;
  clientClubId?: unknown;
  sharedPhoneConfirmed?: unknown;
  sharedPhoneConfirmedPhone?: unknown;
}): Promise<ParentCreateActionResult> {
  const clubId = await managerClub();
  const closed = await rejectClosedWrites(clubId, { creation: true });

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

  const rpcReady = await probeParentCreateRpcLive();
  const blocked = decideCreateAndLink({ rpcReady });

  if (blocked.ok === false) {
    return { ok: false, message: parentMutationMessage(blocked.block) };
  }

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const supabase = getMembersAdminClient();
  const { data: member, error: memberError } = await supabase
    .from("members")
    .select("id, club_id")
    .eq("id", memberId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (memberError || !member) {
    return { ok: false, message: "Member not found." };
  }

  const { count, error: countError } = await supabase
    .from("members_parents")
    .select("parent_id", { count: "exact", head: true })
    .eq("member_id", memberId);

  if (countError) {
    return { ok: false, message: "Unable to verify existing parent links." };
  }

  if (activeParentLimitReached(count ?? 0)) {
    return {
      ok: false,
      message: "This child already has the maximum number of active parents.",
    };
  }

  const duplicate = await rejectDuplicateCreate(
    supabase,
    clubId,
    contact.contact.email,
    contact.contact.phone,
    input.sharedPhoneConfirmed,
    input.sharedPhoneConfirmedPhone
  );

  if (duplicate) {
    return duplicate;
  }

  const { data: createdId, error: rpcError } = await supabase.rpc(
    "create_parent_contact_and_link",
    {
      p_club_id: clubId,
      p_member_id: memberId,
      p_first_name: contact.contact.firstName,
      p_last_name: contact.contact.lastName,
      p_email: contact.contact.email,
      p_phone: contact.contact.phone,
      p_relation: relation,
    }
  );

  if (rpcError || !createdId) {
    console.error("[parents] create and link failed", { code: rpcError?.code });
    return { ok: false, message: "Unable to save parent." };
  }

  revalidateParent(createdId, [memberId]);
  return { ok: true, message: "Parent created and linked.", parentId: createdId };
}

export async function previewParentCreateDuplicates(input: {
  email?: unknown;
  phone?: unknown;
}): Promise<
  | {
      ok: true;
      kind: ParentCreateDuplicateKind;
      message: string | null;
      candidates: ParentCreateCandidate[];
      existingParentId?: number;
    }
  | { ok: false; message: string }
> {
  const clubId = await managerClub();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const schemaReady = await probeParentsClubSchemaLive();

  if (!schemaReady) {
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  const email = typeof input.email === "string" ? input.email : null;
  const phone = typeof input.phone === "string" ? input.phone : null;
  const supabase = getMembersAdminClient();
  const candidates = await loadClubParentCandidates(supabase, clubId);

  if (candidates === "error") {
    return { ok: false, message: "Unable to verify existing parent contacts." };
  }

  const match = matchParentCreateDuplicates({ email, phone }, candidates);
  const decision = decideParentCreateDuplicates({ match });

  if (isFailure(decision)) {
    return {
      ok: true,
      kind: decision.kind,
      message: decision.message,
      candidates: decision.candidates,
      existingParentId: decision.existingParentId,
    };
  }

  return { ok: true, kind: "new", message: null, candidates: [] };
}

export async function previewParentCreateChildren(
  rawMemberIds: unknown
): Promise<{ ok: true } | { ok: false; message: string }> {
  const clubId = await managerClub();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const schemaReady = await probeParentsClubSchemaLive();

  if (!schemaReady) {
    return { ok: false, message: PARENT_MANAGEMENT_PREPARED_MESSAGE };
  }

  if (rawMemberIds == null) {
    return { ok: true };
  }

  if (!Array.isArray(rawMemberIds)) {
    return { ok: false, message: "Choose a valid child." };
  }

  const memberIds: number[] = [];

  for (const value of rawMemberIds) {
    const memberId = typeof value === "number" ? value : Number(value);

    if (!Number.isInteger(memberId) || memberId <= 0) {
      return { ok: false, message: "Member not found." };
    }

    if (!memberIds.includes(memberId)) {
      memberIds.push(memberId);
    }
  }

  if (memberIds.length === 0) {
    return { ok: true };
  }

  const supabase = getMembersAdminClient();

  for (const memberId of memberIds) {
    const { data: member, error: memberError } = await supabase
      .from("members")
      .select("id, club_id")
      .eq("id", memberId)
      .eq("club_id", clubId)
      .maybeSingle();

    if (memberError) {
      return { ok: false, message: "Unable to verify the selected child." };
    }

    if (!member) {
      return { ok: false, message: "Member not found." };
    }

    const { count, error: countError } = await supabase
      .from("members_parents")
      .select("parent_id", { count: "exact", head: true })
      .eq("member_id", memberId);

    if (countError) {
      return { ok: false, message: "Unable to verify existing parent links." };
    }

    if (activeParentLimitReached(count ?? 0)) {
      return {
        ok: false,
        message: "This child already has the maximum number of active parents.",
      };
    }
  }

  return { ok: true };
}

export async function createParentContact(input: {
  firstName: unknown;
  lastName: unknown;
  email?: unknown;
  phone?: unknown;
  clientClubId?: unknown;
  sharedPhoneConfirmed?: unknown;
  sharedPhoneConfirmedPhone?: unknown;
}): Promise<ParentCreateActionResult> {
  const clubId = await managerClub();
  const closed = await rejectClosedWrites(clubId, { creation: true });

  if (closed) {
    return closed;
  }

  const contact = parseParentContact(input, clubId ?? "");

  if (isFailure(contact)) {
    return { ok: false, message: contact.message };
  }

  const supabase = getMembersAdminClient();
  const duplicate = await rejectDuplicateCreate(
    supabase,
    contact.contact.clubId,
    contact.contact.email,
    contact.contact.phone,
    input.sharedPhoneConfirmed,
    input.sharedPhoneConfirmedPhone
  );

  if (duplicate) {
    return duplicate;
  }

  const { data, error } = await supabase
    .from("parents")
    .insert({
      club_id: contact.contact.clubId,
      first_name: contact.contact.firstName,
      last_name: contact.contact.lastName,
      email: contact.contact.email,
      phone: contact.contact.phone,
    })
    .select("id")
    .maybeSingle();

  if (error || !data) {
    console.error("[parents] create failed", { code: error?.code });
    return { ok: false, message: "Unable to save parent." };
  }

  revalidateParent(data.id);
  return { ok: true, message: "Parent saved.", parentId: data.id };
}

export async function searchClubMembersForParent(rawQuery: string): Promise<
  | {
      ok: true;
      members: Array<{ id: number; firstName: string; lastName: string }>;
    }
  | { ok: false; message: string }
> {
  const clubId = await managerClub();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const term = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 80) : "";

  if (!term || /[,"()\\]/.test(term)) {
    return { ok: true, members: [] };
  }

  const visible = term.replace(/[%_]/g, "");
  const quoted = `"%${visible}%"`;
  const supabase = getMembersAdminClient();
  const { data, error } = await supabase
    .from("members")
    .select("id, first_name, last_name")
    .eq("club_id", clubId)
    .or(`first_name.ilike.${quoted},last_name.ilike.${quoted}`)
    .order("last_name", { ascending: true })
    .limit(20);

  if (error) {
    console.error("[parents] member search failed", { code: error.code });
    return { ok: false, message: "Unable to search members." };
  }

  return {
    ok: true,
    members: (data ?? []).map((member) => ({
      id: member.id,
      firstName: member.first_name,
      lastName: member.last_name,
    })),
  };
}

async function loadClubName(
  supabase: ReturnType<typeof getMembersAdminClient>,
  clubId: string
): Promise<string> {
  const { data, error } = await supabase
    .from("club")
    .select("name")
    .eq("id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error("Unable to load club.");
  }

  return data?.name?.trim() || "Club";
}

async function linkedChildrenForExport(
  clubId: string,
  parentIds: number[]
): Promise<
  Map<
    number,
    Array<{ firstName: string; lastName: string; relation: string | null }>
  > | null
> {
  const grouped = new Map<
    number,
    Array<{ firstName: string; lastName: string; relation: string | null }>
  >();

  if (parentIds.length === 0) {
    return grouped;
  }

  const supabase = getMembersAdminClient();
  const links: Array<{
    parent_id: number;
    member_id: number;
    relation: string | null;
  }> = [];

  for (const parentChunk of chunkIds(parentIds)) {
    const page = await loadPagedRows<{
      parent_id: number;
      member_id: number;
      relation: string | null;
    }>((from, to) =>
        supabase
          .from("members_parents")
          .select("parent_id, member_id, relation")
          .in("parent_id", parentChunk)
          .order("parent_id", { ascending: true })
          .order("member_id", { ascending: true })
          .range(from, to)
    );

    if (page === "error") {
      console.error("[parents] export links failed");
      return null;
    }

    links.push(...page);
  }

  if (links.length === 0) {
    return grouped;
  }

  const memberIds = Array.from(new Set(links.map((link) => link.member_id)));
  const members: Array<{
    id: number;
    first_name: string;
    last_name: string;
  }> = [];

  for (const memberChunk of chunkIds(memberIds)) {
    const page = await loadPagedRows<{
      id: number;
      first_name: string;
      last_name: string;
    }>((from, to) =>
      supabase
        .from("members")
        .select("id, first_name, last_name")
        .eq("club_id", clubId)
        .in("id", memberChunk)
        .order("id", { ascending: true })
        .range(from, to)
    );

    if (page === "error") {
      console.error("[parents] export linked members failed");
      return null;
    }

    members.push(...page);
  }

  const membersById = new Map(members.map((member) => [member.id, member]));

  for (const link of links) {
    const member = membersById.get(link.member_id);
    if (!member) continue;
    const current = grouped.get(link.parent_id) ?? [];
    current.push({
      firstName: member.first_name,
      lastName: member.last_name,
      relation: link.relation,
    });
    grouped.set(link.parent_id, current);
  }

  return grouped;
}

export async function listParentsForExport(
  rawQuery = "",
  rawMember = ""
): Promise<ParentsExportPayload> {
  const clubId = await managerClub();
  const exportedOn = parentsExportDate();
  const search = typeof rawQuery === "string" ? rawQuery : "";
  const member = typeof rawMember === "string" ? rawMember : "";
  const filterLabel = parentsDirectoryFilterLabel(search, member);

  if (!clubId) {
    return { clubName: "Club", search: filterLabel, exportedOn, rows: [] };
  }

  const schemaReady = await probeParentsClubSchemaLive();

  if (!schemaReady) {
    return {
      clubName: await loadClubName(getMembersAdminClient(), clubId),
      search: filterLabel,
      exportedOn,
      rows: [],
    };
  }

  const supabase = getMembersAdminClient();
  const parents: Array<{
    id: number;
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
    createdAt: string;
  }> = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("parents")
      .select("id, club_id, first_name, last_name, email, phone, created_at")
      .eq("club_id", clubId)
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + EXPORT_PAGE_SIZE - 1);

    if (error) {
      throw new Error("Unable to export parents.");
    }

    const page = parentsVisibleToClub(
      (data ?? []).map((row) => ({
        id: row.id,
        clubId: row.club_id,
        firstName: row.first_name,
        lastName: row.last_name,
        email: row.email,
        phone: row.phone,
        createdAt: row.created_at ?? "",
      })),
      clubId
    );
    parents.push(...page);

    if ((data ?? []).length < EXPORT_PAGE_SIZE) {
      break;
    }
    from += EXPORT_PAGE_SIZE;
  }

  let visible = parents.filter((parent) =>
    parentMatchesDirectorySearch(parent, search)
  );
  const linkedFilter = await parentIdsLinkedToMemberFilter(clubId, member);

  if (linkedFilter === "error") {
    throw new Error("Unable to export parents.");
  }

  if (linkedFilter) {
    visible = visible.filter((parent) => linkedFilter.has(parent.id));
  }

  const children = await linkedChildrenForExport(
    clubId,
    visible.map((parent) => parent.id)
  );

  if (!children) {
    throw new Error("Unable to export parents.");
  }

  return {
    clubName: await loadClubName(supabase, clubId),
    search: filterLabel,
    exportedOn,
    rows: visible.map((parent) => ({
      name: parentExportName(parent.firstName, parent.lastName),
      email: parent.email ?? "",
      phone: parent.phone ?? "",
      children: formatParentsLinkedChildren(children.get(parent.id) ?? []),
      relationship: formatParentsLinkedRelationships(
        children.get(parent.id) ?? [],
        parentRelationLabel
      ),
      created: parent.createdAt,
    })),
  };
}

export async function exportParentsWorkbook(
  rawQuery = "",
  columns?: readonly string[],
  rawMember = ""
): Promise<{
  filename: string;
  base64: string;
}> {
  await managerClub();
  const selected = parseParentsExportColumns(columns);
  if (selected.length === 0) {
    throw new Error("Select at least one column.");
  }
  const payload = await listParentsForExport(rawQuery, rawMember);
  const bytes = await buildParentsExportWorkbook(payload.rows, selected);
  return {
    filename: parentsExportFilename(payload.exportedOn),
    base64: Buffer.from(bytes).toString("base64"),
  };
}
