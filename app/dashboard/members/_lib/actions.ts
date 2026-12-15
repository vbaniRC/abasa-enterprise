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

async function resolveFilteredMemberIds(
  supabase: MembersAdminClient,
  clubId: string,
  programId: string | null,
  groupId: string | null,
  knownProgramGroups?: MembersGroupFilterOption[]
): Promise<number[] | null> {
  if (!programId && !groupId) {
    return null;
  }

  if (groupId) {
    const { data, error } = await supabase
      .from("members_groups")
      .select("member_id")
      .eq("group_id", groupId);

    if (error) {
      throw new Error(error.message);
    }

    return Array.from(
      new Set((data ?? []).map((row) => row.member_id).filter(Boolean))
    );
  }

  // Prefer already-loaded Program Groups from the options query to avoid a
  // second identical groups round-trip when filtering by Program only.
  let groupIds = knownProgramGroups?.map((group) => group.id) ?? null;

  if (!groupIds) {
    const { data: programGroups, error: programGroupsError } = await supabase
      .from("groups")
      .select("id")
      .eq("club_id", clubId)
      .eq("program_id", programId!);

    if (programGroupsError) {
      throw new Error(programGroupsError.message);
    }

    groupIds = (programGroups ?? []).map((group) => group.id);
  }

  if (groupIds.length === 0) {
    return [];
  }

  const { data: memberships, error: membershipsError } = await supabase
    .from("members_groups")
    .select("member_id")
    .in("group_id", groupIds);

  if (membershipsError) {
    throw new Error(membershipsError.message);
  }

  return Array.from(
    new Set((memberships ?? []).map((row) => row.member_id).filter(Boolean))
  );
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

export async function getMembers(query: MembersQuery): Promise<MembersResult> {
  const parsed = membersQuerySchema.parse(query);
  const { supabase, clubId } = await requireMembersManagerContext();
  const from = (parsed.page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  if (!clubId) {
    return emptyMembersResult(parsed, false);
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

  const requestedGroupId = parseFilterId(parsed.group);
  const selectedGroupId =
    requestedGroupId && groups.some((group) => group.id === requestedGroupId)
      ? requestedGroupId
      : null;

  if (parsed.status === "pending") {
    return {
      ...emptyMembersResult(parsed, true, programs, groups),
      program: selectedProgramId ?? "",
      group: selectedGroupId ?? "",
    };
  }

  const filteredMemberIds = await resolveFilteredMemberIds(
    supabase,
    clubId,
    selectedProgramId,
    selectedGroupId,
    selectedProgramId ? groups : undefined
  );

  if (filteredMemberIds && filteredMemberIds.length === 0) {
    return {
      ...emptyMembersResult(parsed, true, programs, groups),
      program: selectedProgramId ?? "",
      group: selectedGroupId ?? "",
    };
  }

  let membersQuery = supabase
    .from("members")
    .select(
      "id, club_id, first_name, last_name, email, phone, active, created_at, photo_path, external_code, oib, gender, address",
      { count: "exact" }
    )
    .eq("club_id", clubId);

  if (filteredMemberIds) {
    membersQuery = membersQuery.in("id", filteredMemberIds);
  }

  const searchFilter = buildMembersSearchOrFilter(parsed.search);
  if (searchFilter) {
    membersQuery = membersQuery.or(searchFilter);
  }

  if (parsed.status === "active") {
    membersQuery = membersQuery.eq("active", true);
  }

  if (parsed.status === "inactive") {
    membersQuery = membersQuery.eq("active", false);
  }

  const { data, error, count } = await membersQuery
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    throw new Error(error.message);
  }

  const totalCount = count ?? 0;

  return {
    members: (data ?? []).map(toMemberRecord),
    count: totalCount,
    clubFound: true,
    page: parsed.page,
    pageSize: PAGE_SIZE,
    totalPages: Math.max(1, Math.ceil(totalCount / PAGE_SIZE)),
    search: parsed.search,
    status: parsed.status,
    program: selectedProgramId ?? "",
    group: selectedGroupId ?? "",
    programs,
    groups,
  };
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
