export type MembersFilterParams = {
  search?: string;
  status?: string;
  program?: string;
  group?: string;
  page?: number | string;
};

/** Raw request identity so equivalent parsed queries still complete pending UI. */
export function membersDirectoryRequestKey(
  searchParams?: Record<string, string | string[] | undefined>
): string {
  const params = new URLSearchParams();
  const entries = Object.entries(searchParams ?? {}).sort(([left], [right]) =>
    left.localeCompare(right)
  );

  for (const [key, value] of entries) {
    if (Array.isArray(value)) {
      for (const item of value) {
        params.append(key, item);
      }
    } else if (typeof value === "string") {
      params.set(key, value);
    }
  }

  return params.toString();
}

export function buildMembersHref(params: MembersFilterParams): string {
  const query = new URLSearchParams();

  if (params.search) {
    query.set("search", params.search);
  }

  if (params.status && params.status !== "all") {
    query.set("status", params.status);
  }

  if (params.program) {
    query.set("program", params.program);
  }

  if (params.group) {
    query.set("group", params.group);
  }

  if (params.page && Number(params.page) > 1) {
    query.set("page", String(params.page));
  }

  const queryString = query.toString();
  return queryString ? `/dashboard/members?${queryString}` : "/dashboard/members";
}
