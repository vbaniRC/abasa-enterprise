import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function pass(label: string, fn: () => void) {
  fn();
  console.log(`PASS ${label}`);
}

pass("members actions include Assign as Coach", () => {
  const menu = source("app/dashboard/members/_components/MemberActionsMenu.tsx");
  const dialog = source(
    "app/dashboard/members/_components/MemberAssignCoachAction.tsx"
  );
  assert.match(menu, /MemberAssignCoachAction/);
  assert.match(dialog, /Assign as Coach/);
  assert.match(dialog, /stays a member/);
  assert.match(dialog, /does not grant login access/);
  assert.match(dialog, /Confirm/);
});

pass("coach profile shows photo and identity controls", () => {
  const page = source("app/dashboard/coaches/[id]/page.tsx");
  const photo = source("app/dashboard/coaches/_components/CoachPhotoUpload.tsx");
  const identity = source(
    "app/dashboard/coaches/_components/CoachIdentityPanel.tsx"
  );
  assert.match(page, /CoachPhotoUpload/);
  assert.match(page, /CoachIdentityPanel/);
  assert.match(photo, /Upload coach photo|Replace coach photo/);
  assert.match(photo, /Save photo/);
  assert.match(photo, /Remove coach photo/);
  assert.match(photo, /Showing the linked member photo/);
  assert.match(identity, /Linked Member/);
  assert.match(identity, /Linked login/);
  assert.match(identity, /Coach access/);
  assert.match(identity, /Remove Coach Role/);
  assert.match(identity, /Unlink member/);
  assert.match(identity, /Unlink login/);
});

pass("directory keeps C1 controls and adds C2 indicators", () => {
  const page = source("app/dashboard/coaches/page.tsx");
  assert.match(page, /CoachesDirectoryActions/);
  assert.match(page, /CoachesDirectoryFilters/);
  assert.match(page, /CoachRowActions/);
  assert.match(page, /Linked Member/);
  assert.match(page, /Linked login/);
  assert.match(page, /Coach access/);
  assert.match(page, /MemberAvatar/);
  assert.match(page, /canDelete=\{directory.canDelete\}/);
});

pass("OWNER delete coach uses a distinct confirmation dialog", () => {
  const row = source("app/dashboard/coaches/_components/CoachRowActions.tsx");
  assert.match(row, /Delete Coach/);
  assert.match(row, /Permanently Delete/);
  assert.match(row, /btnDanger/);
  assert.match(row, /cannot be undone/);
});

console.log("Coach C2 UI contract tests complete.");
