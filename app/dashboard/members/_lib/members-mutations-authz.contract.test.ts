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

const createUpdate = read("app/dashboard/members/actions.ts");
const membersActions = read("app/dashboard/members/_lib/actions.ts");
const groupAssignments = read(
  "app/dashboard/members/_lib/group-assignment-actions.ts"
);
const photoActions = read("app/dashboard/members/_lib/photo-actions.ts");
const photos = read("app/dashboard/members/_lib/photos.ts");
const importPage = read("app/dashboard/members/import/page.tsx");
const importActions = read(
  "app/dashboard/members/import/_lib/import-actions.ts"
);

pass("createMember / updateMember requireClubManager before writes", () => {
  assert.match(
    createUpdate,
    /from "@\/app\/dashboard\/_lib\/authz"/
  );
  assert.match(createUpdate, /requireClubManager/);
  assert.match(createUpdate, /export async function createMember/);
  assert.match(createUpdate, /export async function updateMember/);

  // Each mutator must call requireClubManager (not only requireUserClubId).
  const createBody = createUpdate.slice(
    createUpdate.indexOf("export async function createMember")
  );
  const updateBody = createUpdate.slice(
    createUpdate.indexOf("export async function updateMember")
  );
  assert.match(createBody, /await requireClubManager\(\)/);
  assert.match(updateBody, /await requireClubManager\(\)/);

  // club_id from server access only.
  assert.match(createBody, /const clubId = access\.clubId/);
  assert.match(updateBody, /const clubId = access\.clubId/);
  assert.match(createBody, /club_id:\s*clubId/);
  assert.match(updateBody, /\.eq\("club_id", clubId\)/);

  // Must not take client club_id from FormData.
  assert.doesNotMatch(createUpdate, /formData\.get\(\s*["']club_id["']\s*\)/);
  assert.doesNotMatch(createUpdate, /requireUserClubId/);
});

pass("deleteMember / getMembers / getMemberById use requireClubManager", () => {
  assert.match(
    membersActions,
    /from "@\/app\/dashboard\/_lib\/authz"/
  );
  assert.match(membersActions, /requireClubManager/);
  assert.match(membersActions, /requireMembersManagerContext/);

  const deleteBody = membersActions.slice(
    membersActions.indexOf("export async function deleteMember")
  );
  const getMembersBody = membersActions.slice(
    membersActions.indexOf("export async function getMembers")
  );
  const getMemberBody = membersActions.slice(
    membersActions.indexOf("export async function getMemberById")
  );

  assert.match(deleteBody, /requireMembersManagerContext\(\)/);
  assert.match(getMembersBody, /requireMembersManagerContext\(\)/);
  assert.match(getMemberBody, /requireMembersManagerContext\(\)/);

  // Helper must call requireClubManager and use access.clubId.
  assert.match(
    membersActions,
    /async function requireMembersManagerContext[\s\S]*?requireClubManager\(\)/
  );
  assert.match(
    membersActions,
    /clubId:\s*access\.clubId/
  );

  // No ad-hoc role list in deleteMember; shared authz handles it.
  assert.doesNotMatch(
    deleteBody,
    /\["owner",\s*"admin",\s*"superadmin"\]/
  );
  assert.doesNotMatch(membersActions, /requireUserClubId/);
  assert.doesNotMatch(
    membersActions,
    /formData\.get\(\s*["']club_id["']\s*\)/
  );
});

pass("updateMemberGroupAssignments requires club manager", () => {
  assert.match(
    groupAssignments,
    /from "@\/app\/dashboard\/_lib\/authz"/
  );
  assert.match(groupAssignments, /await requireClubManager\(\)/);
  assert.match(groupAssignments, /const clubId = access\.clubId/);
  assert.match(groupAssignments, /\.eq\("club_id", clubId\)/);
  assert.doesNotMatch(groupAssignments, /requireUserClubId/);
  assert.doesNotMatch(
    groupAssignments,
    /formData\.get\(\s*["']club_id["']\s*\)/
  );
});

pass("photo writes use manager-equivalent canManageMemberPhotos", () => {
  assert.match(photoActions, /requireMemberPhotoWriteAccess/);
  assert.match(photos, /isClubManagerProfile/);
  assert.match(
    photos,
    /export function canManageMemberPhotos[\s\S]*?isClubManagerProfile\(profile\)/
  );
  assert.match(
    photos,
    /if \(!context\.canManagePhotos\)/
  );
  assert.match(photos, /clubId: profile\.club_id/);
});

pass("import page uses requireClubManager; writes stay disabled", () => {
  assert.match(importPage, /requireClubManager/);
  assert.match(importPage, /await requireClubManager\(\)/);
  assert.doesNotMatch(importPage, /requireMembersUser/);
  assert.match(
    importPage,
    /Production writes are disabled for Import 1\.0/
  );
  assert.match(importActions, /getDashboardAccess/);
  assert.match(importActions, /access\.canManageClub/);
  assert.match(importActions, /const clubId = access\.clubId/);
  assert.match(importActions, /IMPORT_PRODUCTION_WRITES_ENABLED/);
});

pass("legacy /dashboard/users pages no longer query members via browser client", () => {
  const usersPage = read("app/dashboard/users/page.tsx");
  const usersAdd = read("app/dashboard/users/add/page.tsx");
  const usersEdit = read("app/dashboard/users/[id]/page.tsx");
  assert.doesNotMatch(usersPage, /supabaseClient|from\(["']members["']\)/);
  assert.doesNotMatch(usersAdd, /supabaseClient|from\(["']members["']\)/);
  assert.doesNotMatch(usersEdit, /supabaseClient|from\(["']members["']\)/);
  assert.match(usersPage, /\/dashboard\/members/);
  assert.match(usersAdd, /\/dashboard\/members\/add/);
  assert.match(usersEdit, /\/dashboard\/members\//);
});

console.log("Members mutations authz contract tests complete.");
