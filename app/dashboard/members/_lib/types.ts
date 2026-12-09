import type { Database } from "@/types/supabase";

export type MemberRow = Database["public"]["Tables"]["members"]["Row"];
export type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];
export type MemberStatus = "active" | "inactive" | "pending";

export type MemberRecord = MemberRow & {
  status: MemberStatus;
};

export type MembersFilterOption = {
  id: string;
  name: string;
};

export type MembersGroupFilterOption = MembersFilterOption & {
  programId: string;
};

export type MembersQuery = {
  page?: number;
  search?: string;
  status?: MemberStatus | "all";
  program?: string;
  group?: string;
};

export type MembersResult = {
  members: MemberRecord[];
  count: number;
  clubFound: boolean;
  page: number;
  pageSize: number;
  totalPages: number;
  search: string;
  status: MemberStatus | "all";
  program: string;
  group: string;
  programs: MembersFilterOption[];
  groups: MembersGroupFilterOption[];
};

export type MemberActionResult = {
  ok: boolean;
  message: string;
};

export type MemberAssignmentGroup = {
  id: string;
  name: string;
  level: string | null;
  ageGroup: string | null;
};

export type MemberAssignmentProgram = {
  id: string;
  name: string;
  groups: MemberAssignmentGroup[];
};

export type MemberGroupAssignmentData = {
  memberId: number;
  programs: MemberAssignmentProgram[];
  selectedGroupIds: string[];
  /** True when the club has at least one Program row (even if none have Groups). */
  hasClubPrograms: boolean;
  /** True when the club has at least one Group row. */
  hasClubGroups: boolean;
};

export type MemberGroupAssignmentActionResult = {
  ok: boolean;
  message: string;
  selectedGroupIds?: string[];
};
