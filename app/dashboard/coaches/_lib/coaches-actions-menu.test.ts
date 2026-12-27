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

  const add = actions.indexOf("+ Add Coach");
  const print = actions.indexOf("Print / PDF");
  const excel = actions.indexOf("Export to Excel");
  assert.ok(add >= 0);
  assert.ok(print > add);
  assert.ok(excel > print);
  assert.match(actions, />\s*Actions\s*</);
  assert.match(actions, /href="\/dashboard\/coaches\/new"/);
  assert.match(actions, /aria-haspopup="menu"/);
  assert.match(actions, /ArrowDown/);
  assert.match(actions, /Escape/);
});

test("row actions confirm activate and deactivate without deleting", () => {
  const row = readFileSync(
    "app/dashboard/coaches/_components/CoachRowActions.tsx",
    "utf8"
  );
  assert.match(row, /View \/ Edit/);
  assert.match(row, /Activate/);
  assert.match(row, /Deactivate/);
  assert.match(row, /Cancel/);
  assert.match(row, /Confirm/);
  assert.match(row, /coachName/);
  assert.match(row, /Delete Coach/);
  assert.match(row, /Permanently Delete/);
  assert.match(row, /canDelete/);
});

test("reset filters clears the controlled search field", () => {
  const filters = readFileSync(
    "app/dashboard/coaches/_components/CoachesDirectoryFilters.tsx",
    "utf8"
  );
  assert.match(filters, /value=\{search\}/);
  assert.match(filters, /setSearch\(filters\.search\)/);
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
