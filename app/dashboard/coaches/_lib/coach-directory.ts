/**
 * Club-scoped Coaches directory filters, search, and assignment labels.
 * Identity is never inferred from email. Unlinked HR contacts stay distinct
 * from linked coaches who currently have no program or group assignment.
 */

import {
  coachSearchTerm,
  parseCoachId,
  type CoachDirectoryRow,
} from "@/app/dashboard/coaches/_lib/coach-input";

export const COACH_STATUS_FILTERS = ["all", "active", "inactive"] as const;
export type CoachStatusFilter = (typeof COACH_STATUS_FILTERS)[number];

export type CoachDirectoryFilters = {
  search: string;
  status: CoachStatusFilter;
  program: string;
  group: string;
};

export type CoachFilterOption = {
  id: string;
  name: string;
};

export type CoachGroupFilterOption = CoachFilterOption & {
  programId: string;
};

export type CoachAssignmentSource = {
  coachId: string;
  groupId: string;
};

export type CoachProfileAssignmentSource = {
  profileId: string;
  groupId: string;
};

const UNSAFE_SEARCH = /[\u0000-\u001F]/;

export function foldCoachSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLocaleLowerCase("hr-HR");
}

export function parseCoachStatusFilter(value: unknown): CoachStatusFilter {
  const raw = coachSearchTerm(value).trim().toLowerCase();
  if (raw === "active" || raw === "inactive") {
    return raw;
  }
  return "all";
}

export function parseCoachDirectoryFilters(input: {
  q?: unknown;
  search?: unknown;
  status?: unknown;
  program?: unknown;
  group?: unknown;
}): CoachDirectoryFilters {
  const search = coachSearchTerm(input.q ?? input.search)
    .trim()
    .slice(0, 80);
  const program = parseCoachId(coachSearchTerm(input.program).trim()) ?? "";
  const group = parseCoachId(coachSearchTerm(input.group).trim()) ?? "";

  return {
    search: UNSAFE_SEARCH.test(search) ? "" : search,
    status: parseCoachStatusFilter(input.status),
    program,
    group,
  };
}

export function coachFullName(coach: {
  firstName: string;
  lastName: string;
}): string {
  return `${coach.firstName} ${coach.lastName}`.trim();
}

export function coachMatchesSearch(
  coach: {
    firstName: string;
    lastName: string;
    email: string;
  },
  rawSearch: string
): boolean {
  const term = foldCoachSearch(rawSearch.trim());
  if (!term) {
    return true;
  }

  const nameHaystacks = [
    coach.firstName,
    coach.lastName,
    coachFullName(coach),
  ].map(foldCoachSearch);
  const tokens = term.split(/\s+/).filter(Boolean);
  const nameMatch = tokens.every((token) =>
    nameHaystacks.some((value) => value.includes(token))
  );

  if (nameMatch) {
    return true;
  }

  // Single-letter queries stay on names so Č / Š / Ž do not match every email.
  if (term.length < 2) {
    return false;
  }

  return foldCoachSearch(coach.email).includes(term);
}

export function coachAssignmentLabels(input: {
  linkedLogin: boolean;
  programNames: string[];
  groupNames: string[];
}): { programsLabel: string; groupsLabel: string } {
  const programs = uniqueSorted(input.programNames);
  const groups = uniqueSorted(input.groupNames);

  if (programs.length === 0 && groups.length === 0) {
    const empty = input.linkedLogin ? "Unassigned" : "No linked login";
    return { programsLabel: empty, groupsLabel: empty };
  }

  return {
    programsLabel: programs.join(", ") || "Unassigned",
    groupsLabel: groups.join(", ") || "Unassigned",
  };
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).sort(
    (left, right) => left.localeCompare(right, "hr")
  );
}

export function sortCoachDirectory<T extends { lastName: string; firstName: string; id: string }>(
  rows: T[]
): T[] {
  return [...rows].sort((left, right) => {
    const last = left.lastName.localeCompare(right.lastName, "hr", {
      sensitivity: "base",
    });
    if (last !== 0) return last;
    const first = left.firstName.localeCompare(right.firstName, "hr", {
      sensitivity: "base",
    });
    if (first !== 0) return first;
    return left.id.localeCompare(right.id);
  });
}

export function filterCoachDirectory(
  coaches: CoachDirectoryRow[],
  filters: CoachDirectoryFilters
): CoachDirectoryRow[] {
  return sortCoachDirectory(
    coaches.filter((coach) => {
      if (!coachMatchesSearch(coach, filters.search)) {
        return false;
      }

      if (filters.status === "active" && !coach.active) {
        return false;
      }

      if (filters.status === "inactive" && coach.active) {
        return false;
      }

      if (filters.program && !coach.programIds.includes(filters.program)) {
        return false;
      }

      if (filters.group && !coach.groupIds.includes(filters.group)) {
        return false;
      }

      return true;
    })
  );
}

export function resolveCoachAssignments(input: {
  coaches: Array<{ id: string; profileId: string | null }>;
  groups: CoachGroupFilterOption[];
  programs: CoachFilterOption[];
  scheduleAssignments: CoachAssignmentSource[];
  sessionAssignments: CoachProfileAssignmentSource[];
}): Map<
  string,
  {
    linkedLogin: boolean;
    programIds: string[];
    groupIds: string[];
    programsLabel: string;
    groupsLabel: string;
  }
> {
  const groupsById = new Map(input.groups.map((group) => [group.id, group]));
  const programsById = new Map(
    input.programs.map((program) => [program.id, program])
  );
  const groupsByCoach = new Map<string, Set<string>>();
  const coachesByProfile = new Map<string, string[]>();

  for (const coach of input.coaches) {
    groupsByCoach.set(coach.id, new Set());
    if (coach.profileId) {
      const current = coachesByProfile.get(coach.profileId) ?? [];
      current.push(coach.id);
      coachesByProfile.set(coach.profileId, current);
    }
  }

  for (const assignment of input.scheduleAssignments) {
    if (!groupsById.has(assignment.groupId)) continue;
    groupsByCoach.get(assignment.coachId)?.add(assignment.groupId);
  }

  for (const assignment of input.sessionAssignments) {
    if (!groupsById.has(assignment.groupId)) continue;
    const coachIds = coachesByProfile.get(assignment.profileId) ?? [];
    for (const coachId of coachIds) {
      groupsByCoach.get(coachId)?.add(assignment.groupId);
    }
  }

  const resolved = new Map<
    string,
    {
      linkedLogin: boolean;
      programIds: string[];
      groupIds: string[];
      programsLabel: string;
      groupsLabel: string;
    }
  >();

  for (const coach of input.coaches) {
    const groupIds = Array.from(groupsByCoach.get(coach.id) ?? []);
    const groupNames = groupIds
      .map((id) => groupsById.get(id)?.name ?? "")
      .filter(Boolean);
    const programIds = Array.from(
      new Set(
        groupIds
          .map((id) => groupsById.get(id)?.programId ?? "")
          .filter((id) => programsById.has(id))
      )
    );
    const programNames = programIds
      .map((id) => programsById.get(id)?.name ?? "")
      .filter(Boolean);
    const labels = coachAssignmentLabels({
      linkedLogin: Boolean(coach.profileId),
      programNames,
      groupNames,
    });

    resolved.set(coach.id, {
      linkedLogin: Boolean(coach.profileId),
      programIds,
      groupIds,
      ...labels,
    });
  }

  return resolved;
}

export function coachesDirectoryHref(filters: CoachDirectoryFilters): string {
  const query = new URLSearchParams();
  if (filters.search) query.set("q", filters.search);
  if (filters.status !== "all") query.set("status", filters.status);
  if (filters.program) query.set("program", filters.program);
  if (filters.group) query.set("group", filters.group);
  const suffix = query.toString();
  return suffix ? `/dashboard/coaches?${suffix}` : "/dashboard/coaches";
}

export function coachesFilterLabel(
  filters: CoachDirectoryFilters,
  programs: CoachFilterOption[],
  groups: CoachGroupFilterOption[]
): string {
  const parts: string[] = [];
  if (filters.search) parts.push(filters.search);
  if (filters.status !== "all") {
    parts.push(filters.status === "active" ? "Active" : "Inactive");
  }
  if (filters.program) {
    const program = programs.find((item) => item.id === filters.program);
    parts.push(program ? `Program: ${program.name}` : "Program");
  }
  if (filters.group) {
    const group = groups.find((item) => item.id === filters.group);
    parts.push(group ? `Group: ${group.name}` : "Group");
  }
  return parts.join(" · ");
}

export function sanitizeCoachDirectoryFilters(
  filters: CoachDirectoryFilters,
  programs: CoachFilterOption[],
  groups: CoachGroupFilterOption[]
): CoachDirectoryFilters {
  const program = programs.some((item) => item.id === filters.program)
    ? filters.program
    : "";
  const groupMatch = groups.find((item) => item.id === filters.group);
  const group =
    groupMatch && (!program || groupMatch.programId === program)
      ? groupMatch.id
      : "";

  return { ...filters, program, group };
}
