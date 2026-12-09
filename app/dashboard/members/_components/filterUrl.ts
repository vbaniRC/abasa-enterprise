export type MembersFilterParams = {
  search?: string;
  status?: string;
  program?: string;
  group?: string;
  page?: number | string;
};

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
