"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireClubManager } from "@/app/dashboard/_lib/authz";
import {
  getMembersAdminClient,
  getMembersAuthClient,
} from "@/app/dashboard/members/_lib/server";
import {
  isMemberPhotoPathOwnedByClub,
  removeMemberPhotoObject,
} from "@/app/dashboard/members/_lib/photos";
import { buildMembersSearchOrFilter } from "@/app/dashboard/members/_lib/member-search";
import {
  buildMembersExportWorkbook,
  memberExportName,
  memberExportStatus,
  membersExportDate,
  membersExportFilename,
  membersPrintGroupLabel,
  membersPrintProgramLabel,
  type MembersPrintRow,
} from "@/app/dashboard/members/_lib/members-export";
import { parseMembersExportColumns } from "@/app/dashboard/members/_lib/members-print-columns";
import {
  membersGroupFilterLabel,
  parseMembersGroupFilter,
  retainClubGroupIds,
  serializeMembersGroupFilter,
  uniqueMemberIds,
} from "@/app/dashboard/members/_lib/members-group-filter";
import {
  buildMembersPrintGroupSections,
  selectedMembersPrintGroups,
  type MembersPrintGroupMembership,
  type MembersPrintGroupSection,
} from "@/app/dashboard/members/_lib/members-print-groups";
import type {
  MemberActionResult,
  MemberRecord,
  MembersFilterOption,
  MembersGroupFilterOption,
  MembersQuery,
  MembersResult,
  MemberStatus,
} from "@/app/dashboard/members/_lib/types";
const PAGE_SIZE = 10;
const MEMBERSHIP_PAGE_SIZE = 1000;
const MEMBER_ID_FILTER_CHUNK = 100;
const statusSchema = z.enum(["all", "active", "inactive", "pending"]);
const memberIdSchema = z.coerce.number().int().positive();
const filterIdSchema = z.string().uuid();

const membersQuerySchema = z.object({
  page: z.coerce.number().int().positive().catch(1),
  search: z.string().trim().max(120).catch(""),
  status: statusSchema.catch("all"),
  program: z.string().trim().catch(""),
  group: z.string().trim().catch(""),
});

type MembersAdminClient = ReturnType<typeof getMembersAdminClient>;

/**
 * Manager + server club_id for members module reads/writes.
 * club_id always comes from the authenticated profile — never the client.
 */
async function requireMembersManagerContext(): Promise<{
  supabase: MembersAdminClient;
  clubId: string | null;
}> {
  const access = await requireClubManager();
  return {
    supabase: getMembersAdminClient(),
    clubId: access.clubId,
  };
}

function emptyMembersResult(
  parsed: z.infer<typeof membersQuerySchema>,
  clubFound: boolean,
  programs: MembersFilterOption[] = [],
  groups: MembersGroupFilterOption[] = []
): MembersResult {
  return {
    members: [],
    count: 0,
    clubFound,
    page: parsed.page,
    pageSize: PAGE_SIZE,
    totalPages: 1,
    search: parsed.search,
    status: parsed.status,
    program: "",
    group: "",
    programs,
    groups,
  };
}

async function loadClubPrograms(
  supabase: MembersAdminClient,
  clubId: string
): Promise<MembersFilterOption[]> {
  const { data, error } = await supabase
    .from("programs")
    .select("id, name")
    .eq("club_id", clubId)
    .order("name", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((program) => ({
    id: program.id,
    name: program.name,
  }));
}

async function loadClubGroups(
  supabase: MembersAdminClient,
  clubId: string,
  programId: string | null
): Promise<MembersGroupFilterOption[]> {
  let groupsQuery = supabase
    .from("groups")
    .select("id, name, program_id")
    .eq("club_id", clubId)
    .order("name", { ascending: true });

  if (programId) {
    groupsQuery = groupsQuery.eq("program_id", programId);
  }

  const { data, error } = await groupsQuery;

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((group) => ({
    id: group.id,
    name: group.name,
    programId: group.program_id,
  }));
}

function parseFilterId(value: string): string | null {
  if (!value) {
    return null;
  }

  const parsed = filterIdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

async function loadMemberIdsForGroups(
  supabase: MembersAdminClient,
  groupIds: string[]
): Promise<number[]> {
  const memberIds: number[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("members_groups")
      .select("member_id")
      .in("group_id", groupIds)
      .order("member_id", { ascending: true })
      .order("group_id", { ascending: true })
      .range(from, from + MEMBERSHIP_PAGE_SIZE - 1);

    if (error) {
      throw new Error(error.message);
    }

    const page = data ?? [];
    for (const row of page) {
      if (row.member_id) {
        memberIds.push(row.member_id);
      }
    }

    if (page.length < MEMBERSHIP_PAGE_SIZE) {
      break;
    }

    from += MEMBERSHIP_PAGE_SIZE;
  }

  return uniqueMemberIds(memberIds);
}

async function resolveFilteredMemberIds(
  supabase: MembersAdminClient,
  clubId: string,
  programId: string | null,
  groupIds: string[],
  knownProgramGroups?: MembersGroupFilterOption[]
): Promise<number[] | null> {
  if (!programId && groupIds.length === 0) {
    return null;
  }

  if (groupIds.length > 0) {
    return loadMemberIdsForGroups(supabase, groupIds);
  }

  // Prefer already-loaded Program Groups from the options query to avoid a
  // second identical groups round-trip when filtering by Program only.
  let programGroupIds = knownProgramGroups?.map((group) => group.id) ?? null;

  if (!programGroupIds) {
    const { data: programGroups, error: programGroupsError } = await supabase
      .from("groups")
      .select("id")
      .eq("club_id", clubId)
      .eq("program_id", programId!);

    if (programGroupsError) {
      throw new Error(programGroupsError.message);
    }

    programGroupIds = (programGroups ?? []).map((group) => group.id);
  }

  if (programGroupIds.length === 0) {
    return [];
  }

  return loadMemberIdsForGroups(supabase, programGroupIds);
}

function toMemberStatus(active: boolean): MemberStatus {
  return active ? "active" : "inactive";
}

function toMemberRecord(member: {
  active: boolean;
  address?: string | null;
  club_id: string;
  created_at: string | null;
  date_of_birth?: string | null;
  email: string | null;
  external_code?: string | null;
  first_name: string;
  gender?: string | null;
  id: number;
  last_name: string;
  oib?: string | null;
  phone: string | null;
  photo_path: string | null;
}): MemberRecord {
  return {
    ...member,
    address: member.address ?? null,
    date_of_birth: member.date_of_birth ?? null,
    external_code: member.external_code ?? null,
    gender: member.gender ?? null,
    oib: member.oib ?? null,
    photo_path: member.photo_path ?? null,
    status: toMemberStatus(member.active),
  };
}

type MembersListScope = {
  parsed: z.infer<typeof membersQuerySchema>;
  supabase: MembersAdminClient;
  clubId: string | null;
  programs: MembersFilterOption[];
  groups: MembersGroupFilterOption[];
  selectedProgramId: string | null;
  selectedGroupIds: string[];
  filteredMemberIds: number[] | null;
  empty: boolean;
};

async function resolveMembersListScope(
  query: MembersQuery
): Promise<MembersListScope> {
  const parsed = membersQuerySchema.parse(query);
  const { supabase, clubId } = await requireMembersManagerContext();

  if (!clubId) {
    return {
      parsed,
      supabase,
      clubId: null,
      programs: [],
      groups: [],
      selectedProgramId: null,
      selectedGroupIds: [],
      filteredMemberIds: null,
      empty: true,
    };
  }

  // Programs and full club Groups are independent after club_id is known.
  // Selected Program then filters Groups in memory so option lists stay aligned.
  const [programs, clubGroups] = await Promise.all([
    loadClubPrograms(supabase, clubId),
    loadClubGroups(supabase, clubId, null),
  ]);

  const requestedProgramId = parseFilterId(parsed.program);
  const selectedProgramId =
    requestedProgramId && programs.some((program) => program.id === requestedProgramId)
      ? requestedProgramId
      : null;

  const groups = selectedProgramId
    ? clubGroups.filter((group) => group.programId === selectedProgramId)
    : clubGroups;

  const selectedGroupIds = retainClubGroupIds(
    parseMembersGroupFilter(parsed.group),
    new Set(groups.map((group) => group.id))
  );

  if (parsed.status === "pending") {
    return {
      parsed,
      supabase,
      clubId,
      programs,
      groups,
      selectedProgramId,
      selectedGroupIds,
      filteredMemberIds: [],
      empty: true,
    };
  }

  const filteredMemberIds = await resolveFilteredMemberIds(
    supabase,
    clubId,
    selectedProgramId,
    selectedGroupIds,
    selectedProgramId ? groups : undefined
  );

  return {
    parsed,
    supabase,
    clubId,
    programs,
    groups,
    selectedProgramId,
    selectedGroupIds,
    filteredMemberIds,
    empty: Boolean(filteredMemberIds && filteredMemberIds.length === 0),
  };
}

function chunkMemberIds(ids: readonly number[], size: number): number[][] {
  const chunks: number[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }
  return chunks;
}

function applyMembersListFilters<Query>(
  membersQuery: Query,
  scope: MembersListScope,
  memberIds: readonly number[] | null = scope.filteredMemberIds
): Query {
  let next = membersQuery as Query & {
    in: (column: "id", values: number[]) => Query;
    or: (filters: string) => Query;
    eq: (column: "active", value: boolean) => Query;
  };
  if (memberIds) {
    next = next.in("id", [...memberIds]) as typeof next;
  }

  const searchFilter = buildMembersSearchOrFilter(scope.parsed.search);
  if (searchFilter) {
    next = next.or(searchFilter) as typeof next;
  }

  if (scope.parsed.status === "active") {
    next = next.eq("active", true) as typeof next;
  }

  if (scope.parsed.status === "inactive") {
    next = next.eq("active", false) as typeof next;
  }

  return next;
}

type MembersListRow = {
  active: boolean;
  address?: string | null;
  club_id?: string;
  created_at: string | null;
  date_of_birth?: string | null;
  email: string | null;
  external_code?: string | null;
  first_name: string;
  gender?: string | null;
  id: number;
  last_name: string;
  oib?: string | null;
  phone: string | null;
  photo_path?: string | null;
};

function compareMembersByCreatedAtDesc(
  left: { created_at: string | null },
  right: { created_at: string | null }
): number {
  if (left.created_at === right.created_at) return 0;
  if (left.created_at === null) return -1;
  if (right.created_at === null) return 1;
  return left.created_at < right.created_at ? 1 : -1;
}

function toExportRow(member: MembersListRow): MembersPrintRow {
  return {
    name: memberExportName(member.first_name, member.last_name),
    email: member.email ?? "",
    phone: member.phone ?? "",
    status: memberExportStatus(member.active),
    joined: member.created_at ?? "",
    code: member.external_code ?? "",
    birthdate: member.date_of_birth ?? "",
    gender: member.gender ?? "",
    address: member.address ?? "",
  };
}

async function loadMembersForIdChunks(
  scope: MembersListScope,
  columns: string
): Promise<MembersListRow[]> {
  const rows: MembersListRow[] = [];
  const seen = new Set<number>();

  for (const chunk of chunkMemberIds(
    scope.filteredMemberIds ?? [],
    MEMBER_ID_FILTER_CHUNK
  )) {
    let from = 0;

    while (true) {
      const membersQuery = applyMembersListFilters(
        scope.supabase.from("members").select(columns).eq("club_id", scope.clubId!),
        scope,
        chunk
      );
      const { data, error } = await membersQuery
        .order("id", { ascending: true })
        .range(from, from + EXPORT_PAGE_SIZE - 1);

      if (error) {
        throw new Error(error.message);
      }

      const page = (data ?? []) as unknown as MembersListRow[];
      for (const member of page) {
        if (!seen.has(member.id)) {
          seen.add(member.id);
          rows.push(member);
        }
      }

      if (page.length < EXPORT_PAGE_SIZE) {
        break;
      }
      from += EXPORT_PAGE_SIZE;
    }
  }

  return rows;
}

export async function getMembers(query: MembersQuery): Promise<MembersResult> {
  const scope = await resolveMembersListScope(query);
  const { parsed } = scope;
  const from = (parsed.page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  if (!scope.clubId) {
    return emptyMembersResult(parsed, false);
  }

  if (scope.empty) {
    return {
      ...emptyMembersResult(parsed, true, scope.programs, scope.groups),
      program: scope.selectedProgramId ?? "",
      group: serializeMembersGroupFilter(scope.selectedGroupIds),
    };
  }

  const directoryColumns =
    "id, club_id, first_name, last_name, email, phone, active, created_at, photo_path, external_code, oib, gender, address";

  let members: MemberRecord[] = [];
  let totalCount = 0;

  if (scope.filteredMemberIds) {
    const matched = await loadMembersForIdChunks(scope, directoryColumns);
    matched.sort(compareMembersByCreatedAtDesc);
    totalCount = matched.length;
    members = matched.slice(from, to + 1).map(toMemberRecord);
  } else {
    const membersQuery = applyMembersListFilters(
      scope.supabase
        .from("members")
        .select(directoryColumns, { count: "exact" })
        .eq("club_id", scope.clubId),
      scope
    );

    const { data, error, count } = await membersQuery
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      throw new Error(error.message);
    }

    members = (data ?? []).map(toMemberRecord);
    totalCount = count ?? 0;
  }

  return {
    members,
    count: totalCount,
    clubFound: true,
    page: parsed.page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(totalCount / PAGE_SIZE)),
    search: parsed.search,
    status: parsed.status,
    program: scope.selectedProgramId ?? "",
    group: serializeMembersGroupFilter(scope.selectedGroupIds),
    programs: scope.programs,
    groups: scope.groups,
  };
}

const EXPORT_PAGE_SIZE = 1000;

export type MembersExportPayload = {
  clubName: string;
  programName: string;
  groupName: string;
  exportedOn: string;
  rows: MembersPrintRow[];
};

function membersPrintFilterNames(scope: MembersListScope): {
  programName: string;
  groupName: string;
} {
  return {
    programName: membersPrintProgramLabel(
      scope.programs.find((program) => program.id === scope.selectedProgramId)?.name
    ),
    groupName: membersPrintGroupLabel(
      scope.selectedGroupIds.length === 0
        ? null
        : membersGroupFilterLabel(
            scope.groups
              .filter((group) => scope.selectedGroupIds.includes(group.id))
              .map((group) => group.name)
          )
    ),
  };
}

const MEMBERS_EXPORT_COLUMNS =
  "id, first_name, last_name, email, phone, active, created_at, external_code, date_of_birth, gender, address";

async function loadMembersForExport(
  scope: MembersListScope
): Promise<MembersListRow[]> {
  if (!scope.clubId || scope.empty) {
    return [];
  }

  if (scope.filteredMemberIds) {
    const matched = await loadMembersForIdChunks(scope, MEMBERS_EXPORT_COLUMNS);
    matched.sort((left, right) => {
      const created = compareMembersByCreatedAtDesc(left, right);
      return created !== 0 ? created : right.id - left.id;
    });
    return matched;
  }

  const rows: MembersListRow[] = [];
  let from = 0;

  while (true) {
    const membersQuery = applyMembersListFilters(
      scope.supabase
        .from("members")
        .select(MEMBERS_EXPORT_COLUMNS)
        .eq("club_id", scope.clubId),
      scope
    );
    const { data, error } = await membersQuery
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + EXPORT_PAGE_SIZE - 1);

    if (error) {
      throw new Error(error.message);
    }

    const page = (data ?? []) as unknown as MembersListRow[];
    rows.push(...page);

    if (page.length < EXPORT_PAGE_SIZE) {
      break;
    }
    from += EXPORT_PAGE_SIZE;
  }

  return rows;
}

async function loadMemberGroupLinks(
  supabase: MembersAdminClient,
  groupIds: string[]
): Promise<MembersPrintGroupMembership[]> {
  const links: MembersPrintGroupMembership[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from("members_groups")
      .select("member_id, group_id")
      .in("group_id", groupIds)
      .order("member_id", { ascending: true })
      .order("group_id", { ascending: true })
      .range(from, from + MEMBERSHIP_PAGE_SIZE - 1);

    if (error) {
      throw new Error(error.message);
    }

    const page = data ?? [];
    for (const row of page) {
      if (row.member_id && row.group_id) {
        links.push({ memberId: row.member_id, groupId: row.group_id });
      }
    }

    if (page.length < MEMBERSHIP_PAGE_SIZE) {
      break;
    }

    from += MEMBERSHIP_PAGE_SIZE;
  }

  return links;
}

/**
 * All members of the signed-in manager's club that match the active filters.
 * Pagination is ignored so the export is not limited to the current page.
 */
export async function listMembersForExport(
  query: MembersQuery
): Promise<MembersExportPayload> {
  const scope = await resolveMembersListScope(query);
  const exportedOn = membersExportDate();

  if (!scope.clubId || scope.empty) {
    return {
      clubName: scope.clubId ? await loadClubName(scope.supabase, scope.clubId) : "Club",
      ...membersPrintFilterNames(scope),
      exportedOn,
      rows: [],
    };
  }

  const members = await loadMembersForExport(scope);

  return {
    clubName: await loadClubName(scope.supabase, scope.clubId),
    ...membersPrintFilterNames(scope),
    exportedOn,
    rows: members.map(toExportRow),
  };
}

export type MembersGroupedPrintPayload = MembersExportPayload & {
  selectedGroupCount: number;
  sections: MembersPrintGroupSection[];
};

/**
 * Same club-scoped export rows, split into the explicitly selected groups.
 * Does not change the directory filter or write any records.
 */
export async function listMembersForGroupedPrint(
  query: MembersQuery
): Promise<MembersGroupedPrintPayload> {
  const scope = await resolveMembersListScope(query);
  const exportedOn = membersExportDate();
  const selectedGroups = selectedMembersPrintGroups(
    scope.groups,
    scope.selectedGroupIds
  );
  const emptyPayload = {
    clubName: scope.clubId ? await loadClubName(scope.supabase, scope.clubId) : "Club",
    ...membersPrintFilterNames(scope),
    exportedOn,
    rows: [] as MembersPrintRow[],
    selectedGroupCount: selectedGroups.length,
    sections: [] as MembersPrintGroupSection[],
  };

  if (!scope.clubId || scope.empty || selectedGroups.length === 0) {
    return emptyPayload;
  }

  const members = await loadMembersForExport(scope);
  const memberships = await loadMemberGroupLinks(
    scope.supabase,
    selectedGroups.map((group) => group.id)
  );
  const sections = buildMembersPrintGroupSections({
    groups: selectedGroups,
    members: members.map((member) => ({
      id: member.id,
      row: toExportRow(member),
    })),
    memberships,
  });

  return {
    clubName: await loadClubName(scope.supabase, scope.clubId),
    ...membersPrintFilterNames(scope),
    exportedOn,
    rows: members.map(toExportRow),
    selectedGroupCount: selectedGroups.length,
    sections,
  };
}

export async function exportMembersWorkbook(
  query: MembersQuery,
  columns?: readonly string[]
): Promise<{
  filename: string;
  base64: string;
}> {
  const selected = parseMembersExportColumns(columns);
  if (selected.length === 0) {
    throw new Error("Select at least one column.");
  }
  const payload = await listMembersForExport(query);
  const bytes = await buildMembersExportWorkbook(payload.rows, selected);
  return {
    filename: membersExportFilename(payload.exportedOn),
    base64: Buffer.from(bytes).toString("base64"),
  };
}

async function loadClubName(
  supabase: MembersAdminClient,
  clubId: string
): Promise<string> {
  const { data, error } = await supabase
    .from("club")
    .select("name")
    .eq("id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data?.name?.trim() || "Club";
}

export async function getMemberById(memberId: number | string) {
  const parsedMemberId = memberIdSchema.parse(memberId);
  const { supabase, clubId } = await requireMembersManagerContext();

  if (!clubId) {
    return null;
  }

  const { data, error } = await supabase
    .from("members")
    .select(
      "id, club_id, first_name, last_name, email, phone, date_of_birth, active, created_at, photo_path, external_code, oib, gender, address"
    )
    .eq("id", parsedMemberId)
    .eq("club_id", clubId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? toMemberRecord(data) : null;
}

export async function deleteMember(
  memberId: number | string
): Promise<MemberActionResult> {
  const parsed = memberIdSchema.safeParse(memberId);

  if (!parsed.success) {
    return { ok: false, message: "Invalid member ID." };
  }

  // Manager gate inside the action — page ManagerOnlyGate is not enough.
  // requireClubManager redirects non-managers; club_id stays server-derived.
  const { supabase, clubId } = await requireMembersManagerContext();

  if (!clubId) {
    return { ok: false, message: "Club not found." };
  }

  const { data: existing, error: existingError } = await supabase
    .from("members")
    .select("id, photo_path")
    .eq("id", parsed.data)
    .eq("club_id", clubId)
    .maybeSingle();

  if (existingError) {
    console.error("[members] delete lookup failed", {
      clubId,
      code: existingError.code,
    });
    return { ok: false, message: "Unable to verify this member." };
  }

  if (!existing) {
    return { ok: false, message: "Member not found." };
  }

  // Historical roster dependency must be checked before any destructive cleanup.
  const { count: rosterCount, error: rosterError } = await supabase
    .from("training_session_members")
    .select("session_id", { count: "exact", head: true })
    .eq("member_id", parsed.data)
    .eq("club_id", clubId);

  if (rosterError) {
    console.error("[members] roster dependency check failed", {
      clubId,
      code: rosterError.code,
    });
    return {
      ok: false,
      message:
        "Unable to verify historical training session roster dependencies. Deletion was blocked.",
    };
  }

  if ((rosterCount ?? 0) > 0) {
    return {
      ok: false,
      message:
        "This member cannot be deleted because they are part of one or more historical training session rosters. Deactivate the member instead.",
    };
  }

  // Validate photo path ownership while the member row still exists.
  // Storage DELETE RLS checks club folder + manager role only,
  // not members-row existence, because cleanup runs after this DB delete.
  const photoPath =
    existing.photo_path &&
    isMemberPhotoPathOwnedByClub(existing.photo_path, clubId, parsed.data)
      ? existing.photo_path
      : null;

  const { error } = await supabase
    .from("members")
    .delete()
    .eq("id", parsed.data)
    .eq("club_id", clubId);

  if (error) {
    const blob = `${error.code ?? ""} ${error.message ?? ""}`.toLowerCase();
    if (
      blob.includes("23503") ||
      blob.includes("foreign key") ||
      blob.includes("training_session_members")
    ) {
      return {
        ok: false,
        message:
          "This member cannot be deleted because they are part of one or more historical training session rosters. Deactivate the member instead.",
      };
    }

    console.error("[members] delete failed", {
      clubId,
      code: error.code,
    });
    return { ok: false, message: "Unable to delete this member." };
  }

  // Best-effort Storage cleanup after the member row is removed.
  if (photoPath) {
    try {
      await removeMemberPhotoObject(getMembersAuthClient(), photoPath);
    } catch {
      // Storage cleanup failure must not undo a successful delete.
    }
  }

  revalidatePath("/dashboard/members");

  return { ok: true, message: "Member deleted." };
}
