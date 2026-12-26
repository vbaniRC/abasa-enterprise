export type SearchableMember = {
  id: number;
  firstName: string;
  lastName: string;
};

export function foldMemberSearch(value: string): string {
  return value
    .replace(/đ/gi, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("hr")
    .trim();
}

export function memberDisplayName(member: SearchableMember): string {
  return `${member.firstName} ${member.lastName}`.trim();
}

export function memberMatchesQuery(member: SearchableMember, query: string): boolean {
  const needle = foldMemberSearch(query);
  if (!needle) return true;
  const first = foldMemberSearch(member.firstName);
  const last = foldMemberSearch(member.lastName);
  const full = foldMemberSearch(memberDisplayName(member));
  return first.includes(needle) || last.includes(needle) || full.includes(needle);
}

export function filterMembers<T extends SearchableMember>(
  members: readonly T[],
  query: string,
  limit = 50
): T[] {
  const matches = members.filter((member) => memberMatchesQuery(member, query));
  return matches.slice(0, limit);
}
