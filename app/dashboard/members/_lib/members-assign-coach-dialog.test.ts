import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const menu = readFileSync(
  "app/dashboard/members/_components/MemberActionsMenu.tsx",
  "utf8"
);
const dialog = readFileSync(
  "app/dashboard/members/_components/MemberAssignCoachAction.tsx",
  "utf8"
);
const rowMenus = [
  "app/dashboard/members/_components/MemberActionsMenu.tsx",
  "app/dashboard/schedules/_components/ScheduleActionsMenu.tsx",
  "app/dashboard/groups/_components/GroupActionsMenu.tsx",
  "app/dashboard/locations/_components/LocationActionsMenu.tsx",
];

test("row Actions menus use an opaque overlay surface", () => {
  for (const path of rowMenus) {
    const source = readFileSync(path, "utf8");
    assert.match(source, /bg-surface-overlay/);
    assert.doesNotMatch(source, /bg-panel p-1/);
    assert.match(source, /z-30|z-40/);
  }
});

test("Assign as Coach dialog is an opaque portaled modal", () => {
  assert.match(dialog, /createPortal/);
  assert.match(dialog, /document\.body/);
  assert.match(dialog, /role="dialog"/);
  assert.match(dialog, /aria-modal="true"/);
  assert.match(dialog, /aria-labelledby=\{titleId\}/);
  assert.match(dialog, /bg-surface-overlay/);
  assert.match(dialog, /bg-\[rgb\(2_6_23\/0\.72\)\]/);
  assert.match(dialog, /z-\[80\]/);
  assert.match(dialog, /text-center text-lg font-semibold text-heading/);
  assert.match(dialog, /Assign as Coach/);
  assert.match(dialog, /stays a member/);
  assert.match(dialog, /does not grant login access/);
  assert.match(dialog, /Already linked to/);
  assert.match(dialog, />\s*Close\s*</);
  assert.match(dialog, /Open coach profile/);
  assert.match(dialog, /event\.key === "Escape"/);
  assert.match(dialog, /previous\.focus/);
  assert.doesNotMatch(dialog, /bg-panel p-6/);
  assert.match(menu, /MemberAssignCoachAction/);
  assert.match(menu, /triggerRef\.current\?\.focus/);
  assert.match(menu, /createPortal/);
  assert.match(menu, /document\.body/);
  assert.match(menu, /bg-surface-overlay/);
  assert.match(menu, /ArrowDown/);
  assert.match(menu, /addEventListener\("keydown", handleKeyDown, true\)/);
  assert.match(menu, /restoreFocusRef/);
  assert.match(dialog, /focusInsideDialog/);
  assert.match(dialog, /linkedCoachId, message/);
  assert.match(dialog, /disabled=\{loading\}/);
  assert.match(
    dialog,
    /button:not\(\[disabled\]\), a\[href\], select:not\(\[disabled\]\)/
  );
});

test("Assign as Coach keeps the existing link and confirm actions", () => {
  assert.match(dialog, /getMemberCoachLinkState/);
  assert.match(dialog, /assignMemberAsCoach/);
  assert.match(dialog, /Confirm/);
  assert.match(dialog, /href=\{`\/dashboard\/coaches\/\$\{linkedCoachId\}`\}/);
});
