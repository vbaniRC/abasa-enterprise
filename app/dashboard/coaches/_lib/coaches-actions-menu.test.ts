import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("coaches header moves Add Coach into the Actions menu", () => {
  const page = readFileSync("app/dashboard/coaches/page.tsx", "utf8");
  const actions = readFileSync(
    "app/dashboard/coaches/_components/CoachesDirectoryActions.tsx",
    "utf8"
  );

  assert.match(page, /CoachesDirectoryActions/);
  assert.match(page, /heroOverflowVisible/);
  assert.doesNotMatch(page, /href="\/dashboard\/coaches\/new"/);
  assert.doesNotMatch(page, />\s*Add Coach\s*</);

  const add = actions.indexOf("+ {staff.add}");
  const print = actions.indexOf("Print / PDF");
  const excel = actions.indexOf("Export to Excel");
  assert.ok(add >= 0);
  assert.ok(print > add);
  assert.ok(excel > print);
  assert.match(actions, />\s*Actions\s*</);
  assert.match(actions, /href="\/dashboard\/coaches\/new"/);
  assert.match(actions, /CoachOverlayMenu/);

  const overlay = readFileSync(
    "app/dashboard/coaches/_components/CoachOverlayMenu.tsx",
    "utf8"
  );
  assert.match(overlay, /aria-haspopup="menu"/);
  assert.match(overlay, /createPortal/);
  assert.match(overlay, /document\.body/);
  assert.match(overlay, /bg-surface-overlay/);
  assert.match(overlay, /z-40/);
  assert.match(overlay, /w-48/);
  assert.match(overlay, /ArrowDown/);
  assert.match(overlay, /Escape/);
  assert.match(overlay, /disabled/);
  assert.match(overlay, /data-opens-dialog/);
  assert.match(overlay, /triggerIsVisible/);
  assert.match(overlay, /visibleDialogOpen/);
  assert.doesNotMatch(overlay, /bg-panel p-1/);
});

test("row actions confirm activate and deactivate without deleting", () => {
  const row = readFileSync(
    "app/dashboard/coaches/_components/CoachRowActions.tsx",
    "utf8"
  );
  assert.match(row, /View \/ Edit/);
  assert.match(row, /Activate/);
  assert.match(row, /Deactivate/);
  assert.match(row, /CoachOverlayMenu/);
  assert.match(row, /bg-surface-overlay/);
  assert.match(row, /Cancel/);
  assert.match(row, /Confirm/);
  assert.match(row, /coachName/);
  assert.match(row, /Delete Coach|staff\.deleteAction/);
  assert.match(row, /Permanently Delete/);
  assert.match(row, /canDelete/);
  assert.match(row, /data-opens-dialog/);
  assert.match(row, /statusDialogRef\.current\?\.focus/);
  assert.match(row, /deleteDialogRef\.current\?\.focus/);
  assert.match(row, /event\.key !== "Escape"/);
  assert.match(row, /createPortal/);
  assert.match(row, /document\.body/);
  assert.match(row, /data-coach-actions/);
  assert.match(row, /actionsVisible/);
  assert.match(row, /role="status"/);
  assert.match(row, /message && !open && !deleteOpen/);
  assert.match(row, /fixed bottom-4 left-1\/2 z-30/);
  assert.match(row, /fixed inset-0 z-50/);
  assert.doesNotMatch(row, /fixed bottom-4 left-1\/2 z-50/);
});

test("reset filters clears the controlled search field", () => {
  const filters = readFileSync(
    "app/dashboard/coaches/_components/CoachesDirectoryFilters.tsx",
    "utf8"
  );
  assert.match(filters, /value=\{search\}/);
  assert.match(filters, /setSearch\(filters\.search\)/);
  assert.match(filters, /filters\.search !== seenSearch/);
  assert.doesNotMatch(filters, /defaultValue=\{filters\.search\}/);
  assert.match(filters, /Reset filters/);
});

test("members and parents action menus stay in place", () => {
  const members = readFileSync(
    "app/dashboard/members/_components/MembersDirectoryActions.tsx",
    "utf8"
  );
  const parents = readFileSync(
    "app/dashboard/parents/_components/ParentsDirectoryActions.tsx",
    "utf8"
  );
  assert.match(members, /Print Members to PDF/);
  assert.match(parents, /Print Parents to PDF/);
});
