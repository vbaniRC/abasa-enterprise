import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(rel: string) {
  return readFileSync(resolve(rel), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

const page = read("app/dashboard/members/page.tsx");
const searchBar = read("app/dashboard/members/_components/SearchBar.tsx");
const clearFilters = read("app/dashboard/members/_components/ClearMembersFilters.tsx");
const programFilter = read("app/dashboard/members/_components/ProgramFilter.tsx");
const groupFilter = read("app/dashboard/members/_components/GroupFilter.tsx");
const statusFilter = read("app/dashboard/members/_components/StatusFilter.tsx");
const navigation = read(
  "app/dashboard/members/_components/members-directory-navigation.tsx"
);
const editPage = read("app/dashboard/members/[id]/edit/page.tsx");
const groupAssignments = read("app/dashboard/members/_lib/group-assignments.ts");
const memberActions = read("app/dashboard/members/actions.ts");

pass("members directory shares one pending navigation state", () => {
  assert.match(page, /MembersDirectoryNavigation/);
  assert.match(page, /MembersDirectoryResults/);
  assert.match(page, /directoryQueryKey/);
  assert.match(page, /membersDirectoryRequestKey/);
  assert.match(navigation, /Updating member results/);
  assert.match(navigation, /previous search/);
  assert.match(navigation, /aria-live="polite"/);
  assert.match(navigation, /aria-busy=\{pending\}/);
  assert.match(navigation, /motion-reduce:transition-none/);
  assert.match(navigation, /popstate/);
  assert.match(navigation, /could not be updated/);
  assert.match(navigation, /intentHrefRef/);
});

pass("search keeps the 300 ms debounce and uses shared navigation", () => {
  assert.match(searchBar, /SEARCH_DEBOUNCE_MS = 300/);
  assert.match(searchBar, /useMembersDirectoryNavigation/);
  assert.match(searchBar, /navigate\(/);
  assert.doesNotMatch(searchBar, /router\.push/);
  assert.match(searchBar, /Clear search/);
  assert.match(searchBar, /cancelScheduledSearch/);
  assert.doesNotMatch(searchBar, /skipDebounceRef/);
});

pass("clear and filters navigate through the shared pending path", () => {
  assert.match(clearFilters, /useMembersDirectoryNavigation/);
  assert.match(clearFilters, /buildMembersHref\(\{\}\)/);
  assert.match(programFilter, /navigate\(/);
  assert.match(groupFilter, /navigateDirectory/);
  assert.match(statusFilter, /navigate\(/);
  assert.match(statusFilter, /params\.set\("page", "1"\)/);
  assert.doesNotMatch(statusFilter, /disabled=\{isPending\}/);
});

pass("edit member reuses request-cached access and the loaded member", () => {
  assert.match(editPage, /getDashboardAccess/);
  assert.match(editPage, /verifiedMember: member/);
  assert.match(editPage, /member\.club_id === access\.clubId/);
  assert.doesNotMatch(editPage, /getMemberPhotoViewerAccess/);
  assert.match(editPage, /withMemberPhotoUrl\(member\)/);
  assert.match(editPage, /updateMember\.bind\(null, member\.id\)/);
});

pass("group assignment reuse still revalidates manager club scope", () => {
  assert.match(groupAssignments, /requireClubManager/);
  assert.match(groupAssignments, /verifiedMember\.club_id === clubId/);
  assert.match(groupAssignments, /\.eq\("club_id", clubId\)/);
  assert.match(groupAssignments, /canReuseVerifiedMember/);
  assert.doesNotMatch(groupAssignments, /requireUserClubId/);
  assert.doesNotMatch(groupAssignments, /formData\.get/);
});

pass("member update action is unchanged by the edit loader", () => {
  assert.match(memberActions, /export async function updateMember/);
  assert.match(memberActions, /await requireClubManager\(\)/);
});

console.log("Members P2 responsiveness contract tests complete.");
