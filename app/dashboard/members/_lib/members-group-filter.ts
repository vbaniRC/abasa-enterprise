/**
 * Members directory group filter.
 * One selected group stays a single UUID so existing links keep working.
 * Several groups are stored as sorted unique UUIDs joined by commas.
 * The directory treats selected groups with OR logic and never trusts the URL
 * as authorization: callers must keep only groups from the current club.
 */

import { z } from "zod";

const groupIdSchema = z.string().uuid();

export function readMembersGroupSearchParam(
  value: string | readonly string[] | undefined
): string {
  if (Array.isArray(value)) {
    return value.join(",");
  }

  return typeof value === "string" ? value : "";
}

export function parseMembersGroupFilter(
  value: string | readonly string[] | null | undefined
): string[] {
  const raw = Array.isArray(value)
    ? value.join(",")
    : typeof value === "string"
      ? value
      : "";
  const seen = new Set<string>();
  const ids: string[] = [];

  for (const part of raw.split(",")) {
    const token = part.trim();
    if (!token || seen.has(token)) {
      continue;
    }

    const parsed = groupIdSchema.safeParse(token);
    if (!parsed.success) {
      continue;
    }

    seen.add(parsed.data);
    ids.push(parsed.data);
  }

  return ids;
}

export function serializeMembersGroupFilter(ids: readonly string[]): string {
  return Array.from(new Set(ids.filter((id) => groupIdSchema.safeParse(id).success)))
    .sort()
    .join(",");
}

export function retainClubGroupIds(
  requested: readonly string[],
  availableIds: ReadonlySet<string>
): string[] {
  return serializeMembersGroupFilter(
    requested.filter((id) => availableIds.has(id))
  )
    .split(",")
    .filter(Boolean);
}

export function membersGroupFilterLabel(names: readonly string[]): string {
  if (names.length === 0) {
    return "All groups";
  }

  if (names.length === 1) {
    return names[0] ?? "All groups";
  }

  return `${names.length} groups selected`;
}

export function uniqueMemberIds(ids: readonly number[]): number[] {
  return Array.from(new Set(ids.filter((id) => Number.isFinite(id) && id > 0)));
}
