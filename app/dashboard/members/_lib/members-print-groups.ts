/**
 * Members PDF group sections.
 * Uses the already authorized export rows and the current club group filter.
 * A member in several selected groups is listed in each of those sections.
 */

import type { MembersPrintRow } from "@/app/dashboard/members/_lib/members-print-columns";

export const MEMBERS_PRINT_BY_GROUPS_PARAM = "byGroups";

export type MembersPrintGroupOption = {
  id: string;
  name: string;
};

export type MembersPrintGroupMembership = {
  memberId: number;
  groupId: string;
};

export type MembersPrintGroupMember = {
  id: number;
  row: MembersPrintRow;
};

export type MembersPrintGroupSection = {
  id: string;
  name: string;
  rows: MembersPrintRow[];
};

export function readMembersPrintByGroups(
  value: string | readonly string[] | undefined
): boolean {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "1";
}

export function membersPrintGroupHeading(name: string): string {
  return `GROUP: ${name.trim()}`;
}

/**
 * Selected groups keep the club list order already used by the directory.
 * The group filter URL stores sorted ids, so selection order is not available.
 */
export function selectedMembersPrintGroups(
  groups: readonly MembersPrintGroupOption[],
  selectedGroupIds: readonly string[]
): MembersPrintGroupOption[] {
  const selected = new Set(selectedGroupIds);
  return groups
    .filter((group) => selected.has(group.id))
    .map((group) => ({ id: group.id, name: group.name }));
}

export function buildMembersPrintGroupSections(input: {
  groups: readonly MembersPrintGroupOption[];
  members: readonly MembersPrintGroupMember[];
  memberships: readonly MembersPrintGroupMembership[];
}): MembersPrintGroupSection[] {
  const membersByGroup = new Map<string, Set<number>>();

  for (const membership of input.memberships) {
    if (!Number.isFinite(membership.memberId) || membership.memberId <= 0) {
      continue;
    }
    const current = membersByGroup.get(membership.groupId) ?? new Set<number>();
    current.add(membership.memberId);
    membersByGroup.set(membership.groupId, current);
  }

  const sections: MembersPrintGroupSection[] = [];

  for (const group of input.groups) {
    const memberIds = membersByGroup.get(group.id);
    if (!memberIds || memberIds.size === 0) {
      continue;
    }

    const rows: MembersPrintRow[] = [];
    const seen = new Set<number>();
    for (const member of input.members) {
      if (!memberIds.has(member.id) || seen.has(member.id)) {
        continue;
      }
      seen.add(member.id);
      rows.push(member.row);
    }

    if (rows.length === 0) {
      continue;
    }

    sections.push({
      id: group.id,
      name: group.name,
      rows,
    });
  }

  return sections;
}
